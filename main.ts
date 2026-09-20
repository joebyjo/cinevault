import { Notice, Plugin } from "obsidian";
import { CineVaultSettings, DEFAULT_SETTINGS } from "./src/settings/settings";
import { CineVaultSettingTab } from "./src/settings/SettingsTab";
import { TmdbService } from "./src/api/tmdb-service";
import { VaultStore } from "./src/data/vault-store";
import { IndexCache } from "./src/data/index-cache";
import { LibraryRepository } from "./src/data/library-repository";
import { AddMediaModal } from "./src/ui/AddMediaModal";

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
		// finished loading — see loadLibrary() below for why.
		this.app.workspace.onLayoutReady(() => {
			this.loadLibrary();
		});

		this.addRibbonIcon("clapperboard", "Add movie or TV show", () => {
			this.openAddMediaModal();
		});

		this.addCommand({
			id: "cinevault-add-media",
			name: "CineVault: Add movie or TV show",
			callback: () => this.openAddMediaModal(),
		});

		// Still temporary — replaced by the real Library View in Phase 5.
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

	private openAddMediaModal(): void {
		if (!this.settings.tmdbApiKey) {
			new Notice("Set a TMDB API key in CineVault settings first.");
			return;
		}
		new AddMediaModal(this.app, this.tmdbService, this.repository).open();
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
}
