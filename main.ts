import { Notice, Plugin } from "obsidian";
import { CineVaultSettings, DEFAULT_SETTINGS } from "./src/settings/settings";
import { CineVaultSettingTab } from "./src/settings/SettingsTab";
import { TmdbService, friendlyTmdbErrorMessage } from "./src/api/tmdb-service";

export default class CineVaultPlugin extends Plugin {
	settings!: CineVaultSettings;
	tmdbService!: TmdbService;

	async onload(): Promise<void> {
		console.log("CineVault: loading");

		await this.loadSettings();

		this.tmdbService = new TmdbService(() => this.settings.tmdbApiKey);

		this.addSettingTab(new CineVaultSettingTab(this.app, this));

		// Temporary test command — will be replaced by real commands
		// ("Open Library", "Add Movie or TV Show", etc.) in later phases.
		this.addCommand({
			id: "cinevault-hello",
			name: "CineVault: Say hello (test command)",
			callback: () => {
				new Notice("CineVault is alive.");
			},
		});

		// Temporary dev command for verifying the TMDB integration end to
		// end before any search UI exists. Delete this once Phase 4 (the
		// Add flow / search modal) lands.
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
}
