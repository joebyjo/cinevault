import { MarkdownView, Notice, Plugin, WorkspaceLeaf } from "obsidian";
import { CineVaultSettings, DEFAULT_SETTINGS } from "./src/settings/settings";
import { CineVaultSettingTab } from "./src/settings/SettingsTab";
import { TmdbService } from "./src/api/tmdb-service";
import { VaultStore } from "./src/data/vault-store";
import { IndexCache } from "./src/data/index-cache";
import { LibraryRepository } from "./src/data/library-repository";
import { AddMediaModal } from "./src/ui/AddMediaModal";
import { LibraryView, VIEW_TYPE_LIBRARY } from "./src/ui/LibraryView";
import { DetailView, VIEW_TYPE_DETAIL } from "./src/ui/DetailView";
import { DetailModal } from "./src/ui/DetailModal";
import { DashboardTab, DashboardView, VIEW_TYPE_DASHBOARD } from "./src/ui/DashboardView";
import type { TitleRef } from "./src/ui/DiscoverTab";
import { LibraryTriviaProvider, TriviaService } from "./src/data/trivia";
import { localToday } from "./src/data/stats";
import { NotionImporter } from "./src/data/notion-importer";
import { ConfirmModal } from "./src/ui/ConfirmModal";
import type { LibraryTab } from "./src/ui/library-filters";
import { MetadataFieldRegistry, METADATA_FIELDS, assertMetadataCompleteness } from "./src/data/metadata-registry";
import { MetadataRefreshService, createTmdbMetadataProvider } from "./src/data/metadata-refresh-service";
import type { PlannedEntryChanges } from "./src/data/metadata-refresh-service";
import { MetadataReviewModal } from "./src/ui/MetadataReviewModal";

export default class CineVaultPlugin extends Plugin {
	settings!: CineVaultSettings;
	tmdbService!: TmdbService;
	repository!: LibraryRepository;
	vaultStore!: VaultStore;
	metadataRegistry!: MetadataFieldRegistry;
	metadataRefresh!: MetadataRefreshService;
	trivia!: TriviaService;

	async onload(): Promise<void> {

		await this.loadSettings();

		this.tmdbService = new TmdbService(() => this.settings.tmdbApiKey);

		const vaultStore = new VaultStore(this.app, () => this.settings);
		this.vaultStore = vaultStore;
		const indexCache = new IndexCache();
		this.repository = new LibraryRepository(vaultStore, indexCache, () => this.settings.maxRating);
		assertMetadataCompleteness();
		this.metadataRegistry = new MetadataFieldRegistry();
		this.metadataRegistry.registerAll(METADATA_FIELDS);
		const tmdbProvider = createTmdbMetadataProvider(this.tmdbService, () => Boolean(this.settings.tmdbApiKey));
		this.metadataRefresh = new MetadataRefreshService(this.repository, this.metadataRegistry, [tmdbProvider]);

		// Trivia sources for the dashboard: add new ones (TMDB, Wikipedia…) to this list.
		this.trivia = new TriviaService([
			new LibraryTriviaProvider(() => this.repository.getAll(), () => this.settings.maxRating, localToday),
		]);

		this.addSettingTab(new CineVaultSettingTab(this.app, this));

		this.registerEvent(
			this.app.workspace.on("active-leaf-change", (leaf) => {
				this.openCineVaultNoteInReadingView(leaf);
			})
		);
		this.registerEvent(
			this.app.workspace.on("file-open", () => {
				this.openCineVaultNoteInReadingView(this.app.workspace.getMostRecentLeaf());
			})
		);

		this.registerView(
			VIEW_TYPE_LIBRARY,
			(leaf) =>
				new LibraryView(
					leaf,
					this.repository,
					() => this.openAddMediaModal(),
					(entryId) => this.openDetail(entryId),
					() => this.settings,
					() => this.saveSettings()
				)
		);

		this.registerView(
			VIEW_TYPE_DASHBOARD,
			(leaf) =>
				new DashboardView(
					leaf,
					this.repository,
					this.tmdbService,
					this.trivia,
					(entryId) => this.openDetail(entryId),
					(title) => this.openAddMediaModal(title),
					() => this.settings,
					() => this.saveSettings()
				)
		);

		this.registerView(
			VIEW_TYPE_DETAIL,
			(leaf) => new DetailView(leaf, this.repository, () => this.settings.maxRating, (id) => this.metadataRefresh.refreshEntry(id))
		);

		// Defer the initial vault-wide scan until Obsidian's own layout has
		// finished loading — see loadLibrary() below for why.
		this.app.workspace.onLayoutReady(() => {
			this.loadLibrary();
			this.openCineVaultNoteInReadingView(this.app.workspace.getMostRecentLeaf());
		});

		this.addRibbonIcon("clapperboard", "Open CineVault library", () => {
			this.activateLibraryView();
		});

		this.addCommand({
			id: "open-library",
			name: "Open library",
			callback: () => this.activateLibraryView(),
		});

		this.addRibbonIcon("layout-dashboard", "Open CineVault dashboard", () => {
			this.activateDashboardView();
		});

		this.addCommand({
			id: "open-dashboard",
			name: "Open dashboard",
			callback: () => this.activateDashboardView("discover"),
		});

		this.addCommand({
			id: "open-stats",
			name: "Open stats",
			callback: () => this.activateDashboardView("stats"),
		});

		this.addCommand({
			id: "open-watchlist",
			name: "Open watchlist",
			callback: () => this.activateLibraryView("watchlist"),
		});

		this.addCommand({
			id: "open-watched",
			name: "Open watched",
			callback: () => this.activateLibraryView("watched"),
		});

		this.addCommand({
			id: "add-media",
			name: "Add movie or TV show",
			callback: () => this.openAddMediaModal(),
		});

	}

	onunload(): void {
		this.tmdbService?.cancelPendingSearch();
	}

	async loadSettings(): Promise<void> {
		this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
	}

	private openCineVaultNoteInReadingView(leaf: WorkspaceLeaf | null): void {
		if (!leaf || !(leaf.view instanceof MarkdownView)) return;

		const file = leaf.view.file;
		const libraryRootFolder = this.settings.libraryRootFolder.trim().replace(/^\/+|\/+$/g, "");
		if (!file || file.extension !== "md" || !libraryRootFolder) return;
		if (!file.path.startsWith(`${libraryRootFolder}/`)) return;
		if (leaf.view.getMode() !== "preview") {
			const viewState = leaf.getViewState();
			void leaf.setViewState({
				...viewState,
				state: { ...viewState.state, mode: "preview" },
			});
		}
	}

	private openAddMediaModal(title?: TitleRef): void {
		if (!this.settings.tmdbApiKey) {
			new Notice("Set a TMDB API key in CineVault settings first.");
			return;
		}
		const modal = new AddMediaModal(this.app, this.tmdbService, this.repository, () => this.settings.maxRating, (entryId) => this.openDetail(entryId));
		if (title) modal.openAt(title);
		else modal.open();
	}

	/**
	 * Opens the Library View, reusing an existing leaf if one is already
	 * open rather than creating a duplicate (per Obsidian's own guidance:
	 * never hold a reference to a view instance yourself — look it up via
	 * getLeavesOfType each time instead). Passing initialTab uses the
	 * view's setState/getState pair rather than reaching into the view
	 * instance directly.
	 */
	private activateLibraryView(initialTab?: LibraryTab): Promise<void> {
		return this.showInCineVaultTab(VIEW_TYPE_LIBRARY, initialTab ? { activeTab: initialTab } : undefined);
	}

	private activateDashboardView(tab?: DashboardTab): Promise<void> {
		return this.showInCineVaultTab(VIEW_TYPE_DASHBOARD, tab ? { tab } : undefined);
	}

	/**
	 * The library and the dashboard share one tab: this reuses a tab already
	 * showing `type`, else swaps an open library or dashboard tab over to it,
	 * else opens a new tab. With no `state`, a tab already showing `type`
	 * keeps its own (the tab it was on).
	 */
	private async showInCineVaultTab(type: string, state?: Record<string, unknown>): Promise<void> {
		const { workspace } = this.app;
		const leaf: WorkspaceLeaf =
			workspace.getLeavesOfType(type)[0] ??
			workspace.getLeavesOfType(VIEW_TYPE_LIBRARY)[0] ??
			workspace.getLeavesOfType(VIEW_TYPE_DASHBOARD)[0] ??
			workspace.getLeaf("tab");
		if (state || leaf.view.getViewType() !== type) {
			await leaf.setViewState({ type, active: true, state });
		}
		await workspace.revealLeaf(leaf);
	}

	/**
	 * The one place that decides how a detail view opens, per the
	 * "Detail view mode" setting. LibraryView (and anything else that
	 * wants to show a title's details) only ever calls this — it has no
	 * idea whether a tab or a modal results.
	 */
	private openDetail(entryId: string): void {
		if (this.settings.detailViewMode === "modal") {
			new DetailModal(this.app, this.repository, entryId, () => this.settings.maxRating, (id) => this.metadataRefresh.refreshEntry(id)).open();
		} else {
			this.activateDetailView(entryId);
		}
	}

	/**
	 * Opens a Detail tab for the given entry. Per ARCHITECTURE.md decision
	 * #3, each title gets its own tab — but clicking the same title twice
	 * reveals the existing tab rather than opening a duplicate, found by
	 * checking each leaf's current state (never by holding a reference to
	 * a view instance ourselves).
	 */
	private async activateDetailView(entryId: string): Promise<void> {
		const { workspace } = this.app;
		const existing = workspace.getLeavesOfType(VIEW_TYPE_DETAIL).find((leaf) => {
			const state = leaf.getViewState().state as { entryId?: unknown } | undefined;
			return state?.entryId === entryId;
		});

		let leaf: WorkspaceLeaf;
		if (existing) {
			leaf = existing;
		} else {
			leaf = workspace.getLeaf("tab");
			await leaf.setViewState({ type: VIEW_TYPE_DETAIL, active: true, state: { entryId } });
		}

		workspace.revealLeaf(leaf);
	}

	private async loadLibrary(): Promise<void> {
		try {
			const { entries, skippedCount } = await this.repository.loadAll();
			if (skippedCount > 0) {
				new Notice(
					`CineVault: ${skippedCount} file(s) in your library folder couldn't be read and were skipped. Check the developer console for details.`
				);
			}
		} catch (err) {
			console.error("CineVault: failed to load the library from the vault.", err);
			new Notice("CineVault couldn't load your library. Check the developer console for details.");
		}
	}

	async importFromNotion(): Promise<void> {
		if (!this.settings.tmdbApiKey) {
			new Notice("Set a TMDB API key in CineVault settings first.");
			return;
		}
		if (!this.settings.notionApiToken || !this.settings.notionDatabaseId) {
			new Notice("Set the Notion integration token and database ID in CineVault settings first.");
			return;
		}
		try {
			const importer = new NotionImporter(this.tmdbService, this.repository, () => this.settings.maxRating);
			const report = await importer.run({
				token: this.settings.notionApiToken,
				databaseId: this.settings.notionDatabaseId,
				onProgress: (current, total) => new Notice(`Importing Notion entries… ${current}/${total}`),
			});
			new Notice(
				`Notion import complete: ${report.total} total, ${report.imported.length} imported, ` +
					`${report.alreadyExists.length} already existed, ${report.couldNotMatch.length} unmatched, ` +
					`${report.failed.length} failed, ${report.manualReview.length} need manual review.`
			);
		} catch (err) {
			console.error("CineVault: Notion import failed.", err);
			new Notice("CineVault could not import the Notion database. Check the developer console for details.");
		}
	}

	private metadataRefreshRunning = false;
	private metadataRefreshController: AbortController | null = null;

	async migrateLibrary(): Promise<void> {
		try {
			const report = await this.vaultStore.migrateLibrary((current, total) => {
				new Notice(`Migrating library notes… ${current}/${total}`);
			});
			await this.repository.loadAll();
			new Notice(
				`Library migration complete: ${report.updated} updated, ${report.unchanged} unchanged, ` +
				`${report.skipped} skipped, ${report.failed.length} failed.`
			);
		} catch (err) {
			console.error("CineVault: library migration failed.", err);
			new Notice("CineVault could not migrate the library. Check the developer console for details.");
		}
	}

	/** Runs a library-wide refresh behind a cancellable progress notice that is always dismissed. */
	private async runMetadataRefresh(label: string, dryRun: boolean) {
		this.metadataRefreshController = new AbortController();
		const progressNotice = new Notice(`${label}…`, 0);
		progressNotice.noticeEl.createEl("button", { text: "Cancel" }).onclick = () => this.metadataRefreshController?.abort();
		try {
			return await this.metadataRefresh.refreshAll({ dryRun, signal: this.metadataRefreshController.signal, onProgress: (p) => progressNotice.setMessage(`${label} ${p.current}/${p.total}…`) });
		} finally {
			progressNotice.hide();
			this.metadataRefreshController = null;
		}
	}

	/** Fetches TMDB data for the whole library without writing, then opens a review of what would change. */
	async reviewMetadataChanges(): Promise<void> {
		if (!this.settings.tmdbApiKey) { new Notice("Set a TMDB API key in CineVault settings first."); return; }
		if (this.metadataRefreshRunning) { new Notice("CineVault is already refreshing metadata."); return; }
		this.metadataRefreshRunning = true;
		try {
			await this.repository.loadAll();
			const report = await this.runMetadataRefresh("Checking for updates", true);
			if (report.cancelled) { new Notice("Check for updates cancelled."); return; }
			const problems = report.failed + report.notFound;
			const problemText = problems ? ` ${problems} couldn't be checked (see console).` : "";
			if (problems) console.warn("CineVault: titles that couldn't be checked", report.failures);
			if (!report.planned.length) { new Notice(`Everything is up to date.${problemText}`); return; }
			if (problemText) new Notice(problemText.trim());
			new MetadataReviewModal(this.app, report.planned, (selection) => void this.applyReviewedChanges(selection)).open();
		} catch (err) {
			console.error("CineVault: checking for metadata updates failed.", err);
			new Notice("CineVault could not check for updates. Check the developer console for details.");
		} finally { this.metadataRefreshRunning = false; }
	}

	private async applyReviewedChanges(selection: PlannedEntryChanges[]): Promise<void> {
		if (!selection.length) return;
		this.metadataRefreshRunning = true;
		const progress = new Notice("Applying changes…", 0);
		let failed = 0;
		try {
			for (const [i, item] of selection.entries()) {
				progress.setMessage(`Applying changes ${i + 1}/${selection.length}…`);
				try { await this.metadataRefresh.applyPlanned(item.entryId, item.changes); }
				catch (err) { failed++; console.error(`CineVault: couldn't update "${item.title}".`, err); }
			}
		} finally {
			progress.hide();
			this.metadataRefreshRunning = false;
		}
		const done = selection.length - failed;
		new Notice(`Updated ${done} ${done === 1 ? "title" : "titles"}.${failed ? ` ${failed} failed (see console).` : ""}`);
	}
}
