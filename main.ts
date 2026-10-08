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
import { NotionImporter } from "./src/data/notion-importer";
import { ConfirmModal } from "./src/ui/ConfirmModal";
import type { LibraryTab } from "./src/ui/library-filters";
import { MetadataFieldRegistry, METADATA_FIELDS, assertMetadataCompleteness } from "./src/data/metadata-registry";
import { MetadataRefreshService, createTmdbMetadataProvider } from "./src/data/metadata-refresh-service";

export default class CineVaultPlugin extends Plugin {
	settings!: CineVaultSettings;
	tmdbService!: TmdbService;
	repository!: LibraryRepository;
	vaultStore!: VaultStore;
	metadataRegistry!: MetadataFieldRegistry;
	metadataRefresh!: MetadataRefreshService;

	async onload(): Promise<void> {
		console.log("CineVault: loading");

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

		this.addSettingTab(new CineVaultSettingTab(this.app, this));

		this.registerEvent(
			this.app.workspace.on("active-leaf-change", (leaf) => {
				this.openCineVaultNoteInReadingView(leaf);
			})
		);
		this.registerEvent(
			this.app.workspace.on("file-open", () => {
				this.openCineVaultNoteInReadingView(this.app.workspace.activeLeaf);
			})
		);

		this.registerView(
			VIEW_TYPE_LIBRARY,
			(leaf) =>
				new LibraryView(
					leaf,
					this.repository,
					() => this.openAddMediaModal(),
					(entryId) => this.openDetail(entryId)
				)
		);

		this.registerView(
			VIEW_TYPE_DETAIL,
			(leaf) => new DetailView(leaf, this.repository, () => this.settings.maxRating)
		);

		// Defer the initial vault-wide scan until Obsidian's own layout has
		// finished loading — see loadLibrary() below for why.
		this.app.workspace.onLayoutReady(() => {
			this.loadLibrary();
			this.openCineVaultNoteInReadingView(this.app.workspace.activeLeaf);
		});

		this.addRibbonIcon("clapperboard", "Open CineVault library", () => {
			this.activateLibraryView();
		});

		this.addCommand({
			id: "cinevault-open-library",
			name: "CineVault: Open Library",
			callback: () => this.activateLibraryView(),
		});

		this.addCommand({
			id: "cinevault-open-watchlist",
			name: "CineVault: Open Watchlist",
			callback: () => this.activateLibraryView("watchlist"),
		});

		this.addCommand({
			id: "cinevault-open-watched",
			name: "CineVault: Open Watched",
			callback: () => this.activateLibraryView("watched"),
		});

		this.addCommand({
			id: "cinevault-add-media",
			name: "CineVault: Add movie or TV show",
			callback: () => this.openAddMediaModal(),
		});

	}

	onunload(): void {
		this.tmdbService?.cancelPendingSearch();
		console.log("CineVault: unloading");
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

	private openAddMediaModal(): void {
		if (!this.settings.tmdbApiKey) {
			new Notice("Set a TMDB API key in CineVault settings first.");
			return;
		}
		new AddMediaModal(this.app, this.tmdbService, this.repository, () => this.settings.maxRating, (entryId) => this.openDetail(entryId)).open();
	}

	/**
	 * Opens the Library View, reusing an existing leaf if one is already
	 * open rather than creating a duplicate (per Obsidian's own guidance:
	 * never hold a reference to a view instance yourself — look it up via
	 * getLeavesOfType each time instead). Passing initialTab uses the
	 * view's setState/getState pair rather than reaching into the view
	 * instance directly.
	 */
	private async activateLibraryView(initialTab?: LibraryTab): Promise<void> {
		const { workspace } = this.app;
		const existing = workspace.getLeavesOfType(VIEW_TYPE_LIBRARY);

		let leaf: WorkspaceLeaf;
		if (existing.length > 0) {
			leaf = existing[0];
			if (initialTab) {
				await leaf.setViewState({ type: VIEW_TYPE_LIBRARY, active: true, state: { activeTab: initialTab } });
			}
		} else {
			leaf = workspace.getLeaf("tab");
			await leaf.setViewState({
				type: VIEW_TYPE_LIBRARY,
				active: true,
				state: initialTab ? { activeTab: initialTab } : undefined,
			});
		}

		workspace.revealLeaf(leaf);
	}

	/**
	 * The one place that decides how a detail view opens, per the
	 * "Detail view mode" setting. LibraryView (and anything else that
	 * wants to show a title's details) only ever calls this — it has no
	 * idea whether a tab or a modal results.
	 */
	private openDetail(entryId: string): void {
		if (this.settings.detailViewMode === "modal") {
			new DetailModal(this.app, this.repository, entryId, () => this.settings.maxRating).open();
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
			console.log(`CineVault: loaded ${entries.length} library entries.`);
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
			console.log("CineVault: Notion import report", report);
		} catch (err) {
			console.error("CineVault: Notion import failed.", err);
			new Notice("CineVault could not import the Notion database. Check the developer console for details.");
		}
	}

	private metadataRefreshRunning = false;
	private metadataRefreshController: AbortController | null = null;

	async migrateLibrary(refreshMetadata = Boolean(this.settings.tmdbApiKey)): Promise<void> {
		if (this.metadataRefreshRunning) { new Notice("CineVault is already refreshing metadata."); return; }
		try {
			const report = await this.vaultStore.migrateLibrary((current, total) => {
				new Notice(`Migrating library notes… ${current}/${total}`);
			});
			await this.repository.loadAll();
			let metadataText = "";
			if (refreshMetadata && this.settings.tmdbApiKey) {
				this.metadataRefreshRunning = true;
				this.metadataRefreshController = new AbortController();
				const progressNotice = new Notice("Refreshing metadata…", 0);
				progressNotice.noticeEl.createEl("button", { text: "Cancel" }).onclick = () => this.metadataRefreshController?.abort();
				const metadata = await this.metadataRefresh.refreshAll({ signal: this.metadataRefreshController.signal, onProgress: (p) => progressNotice.setMessage(`Refreshing metadata ${p.current}/${p.total}…`) });
				progressNotice.hide();
				this.metadataRefreshController = null;
				metadataText = ` Metadata: ${metadata.refreshed} refreshed, ${metadata.unchanged} unchanged, ${metadata.notFound} not found, ${metadata.failed} failed.`;
			}
			new Notice(
				`Library migration complete: ${report.updated} updated, ${report.unchanged} unchanged, ` +
				`${report.skipped} skipped, ${report.failed.length} failed.` + metadataText
			);
		} catch (err) {
			console.error("CineVault: library migration failed.", err);
			new Notice("CineVault could not migrate the library. Check the developer console for details.");
		} finally { this.metadataRefreshRunning = false; }
	}

	async previewMetadataRefresh(): Promise<void> {
		if (!this.settings.tmdbApiKey) { new Notice("Set a TMDB API key in CineVault settings first."); return; }
		if (this.metadataRefreshRunning) { new Notice("CineVault is already refreshing metadata."); return; }
		this.metadataRefreshRunning = true;
		try {
			await this.repository.loadAll();
			this.metadataRefreshController = new AbortController();
			const progressNotice = new Notice("Previewing metadata…", 0);
			progressNotice.noticeEl.createEl("button", { text: "Cancel" }).onclick = () => this.metadataRefreshController?.abort();
			const report = await this.metadataRefresh.refreshAll({ dryRun: true, signal: this.metadataRefreshController.signal, onProgress: (p) => progressNotice.setMessage(`Previewing metadata ${p.current}/${p.total}…`) });
			progressNotice.hide();
			this.metadataRefreshController = null;
			new Notice(`Metadata preview: ${report.refreshed} entries would change; ${report.unchanged} unchanged.`);
		} catch (err) {
			console.error("CineVault: metadata preview failed.", err);
			new Notice("CineVault could not preview metadata changes.");
		} finally { this.metadataRefreshRunning = false; }
	}
}
