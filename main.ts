import { Notice, Plugin } from "obsidian";
import { CineVaultSettings, DEFAULT_SETTINGS } from "./src/settings/settings";
import { CineVaultSettingTab } from "./src/settings/SettingsTab";

export default class CineVaultPlugin extends Plugin {
	settings!: CineVaultSettings;

	async onload(): Promise<void> {
		console.log("CineVault: loading");

		await this.loadSettings();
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
	}

	onunload(): void {
		console.log("CineVault: unloading");
	}

	async loadSettings(): Promise<void> {
		this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
	}
}
