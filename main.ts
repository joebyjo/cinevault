import { Notice, Plugin } from "obsidian";
import { CineVaultSettings, DEFAULT_SETTINGS } from "./src/settings/settings";
import { CineVaultSettingTab } from "./src/settings/SettingsTab";
import { TmdbApiError } from "./src/api/tmdb-client";
import { TmdbService, friendlyTmdbErrorMessage } from "./src/api/tmdb-service";
import { VaultStore } from "./src/data/vault-store";
import { IndexCache } from "./src/data/index-cache";
import { DuplicateEntryError, LibraryRepository } from "./src/data/library-repository";

export default class CineVaultPlugin extends Plugin {
	settings!: CineVaultSettings;
	tmdbService!: TmdbService;
	repository!: LibraryRepository;

	async onload(): Promise<void> {
		console.log("CineVault: loading");

		await this.loadSettings();

		this.tmdbService = new TmdbService(() => this.settings.tmdbApiKey);

		const vaultStore = new VaultStore(this.app, () => this.settings);
		const indexCache = new IndexCache();
		this.repository = new LibraryRepository(vaultStore, indexCache);

		this.addSettingTab(new CineVaultSettingTab(this.app, this));

		// Defer the initial vault-wide scan until Obsidian's own layout has
		// finished loading. onLayoutReady runs the callback immediately if
		// layout is already ready, or queues it otherwise — either way it's
		// safer than scanning during onload(), when a freshly-opened vault's
		// metadata cache may not have finished indexing every file yet (the
		// same class of timing issue as the createNote fix above, just at
		// startup instead of immediately after a write).
		this.app.workspace.onLayoutReady(() => {
			this.loadLibrary();
		});

		// Temporary test command — will be replaced by real commands
		// ("Open Library", "Add Movie or TV Show", etc.) in later phases.
		this.addCommand({
			id: "cinevault-hello",
			name: "CineVault: Say hello (test command)",
			callback: () => {
				new Notice("CineVault is alive.");
			},
		});

		// Temporary dev command from Phase 2 — delete once Phase 4's real
		// search UI lands.
		this.addCommand({
			id: "cinevault-test-tmdb-search",
			name: "CineVault: Test TMDB search (dev)",
			callback: async () => {
				try {
					const results = await this.tmdbService.search("interstellar");
					console.log("CineVault TMDB search results for 'interstellar':", results);
					new Notice(`Found ${results.length} results — check the developer console.`);
				} catch (err) {
					console.error("CineVault TMDB search failed:", err);
					new Notice(friendlyTmdbErrorMessage(err));
				}
			},
		});

		// Temporary Phase 3 dev commands — exercise VaultStore/Repository end
		// to end before any Add-flow UI exists. Delete once Phase 4 lands.
		this.addCommand({
			id: "cinevault-test-add-watchlist",
			name: "CineVault: Test add to watchlist (dev)",
			callback: async () => {
				try {
					const details = await this.tmdbService.getDetails(438631, "movie"); // Dune (2021)
					const entry = await this.repository.addToWatchlist(details);
					new Notice(`Added "${entry.title}" to your watchlist.`);
					console.log("CineVault: added to watchlist:", entry);
				} catch (err) {
					this.reportDevError(err);
				}
			},
		});

		this.addCommand({
			id: "cinevault-test-add-watched",
			name: "CineVault: Test add as watched (dev)",
			callback: async () => {
				try {
					const details = await this.tmdbService.getDetails(603, "movie"); // The Matrix (1999)
					const entry = await this.repository.addAsWatched(details, {
						rating: 4.5,
						review: "Bends your mind and holds up on every rewatch.",
						watchedDate: "2026-09-18",
					});
					new Notice(`Added "${entry.title}" as watched.`);
					console.log("CineVault: added as watched:", entry);
				} catch (err) {
					this.reportDevError(err);
				}
			},
		});

		this.addCommand({
			id: "cinevault-print-library",
			name: "CineVault: Print library to console (dev)",
			callback: () => {
				const all = this.repository.getAll();
				console.log(`CineVault: ${all.length} entries in memory:`, all);
				new Notice(`${all.length} entries — check the developer console.`);
			},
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

	private reportDevError(err: unknown): void {
		console.error("CineVault dev command failed:", err);
		if (err instanceof DuplicateEntryError) {
			new Notice(err.message);
		} else if (err instanceof TmdbApiError) {
			new Notice(friendlyTmdbErrorMessage(err));
		} else if (err instanceof Error) {
			new Notice(`CineVault: ${err.message}`);
		} else {
			new Notice("CineVault: something unexpected went wrong. Check the console.");
		}
	}
}
