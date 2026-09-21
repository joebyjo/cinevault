import { App, Notice, PluginSettingTab, Setting } from "obsidian";
import type CineVaultPlugin from "../../main";
import { DEFAULT_SETTINGS } from "./settings";

export class CineVaultSettingTab extends PluginSettingTab {
	plugin: CineVaultPlugin;

	constructor(app: App, plugin: CineVaultPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();

		containerEl.createEl("h2", { text: "CineVault" });

		new Setting(containerEl)
			.setName("TMDB API key")
			.setDesc(
				"Required for searching and fetching movie/TV metadata. Get a free key at themoviedb.org/settings/api. "
			)
			.addText((text) => {
				text.inputEl.type = "password";
				text.inputEl.style.width = "24em";
				text
					.setPlaceholder("Paste your TMDB API key")
					.setValue(this.plugin.settings.tmdbApiKey)
					.onChange(async (value) => {
						this.plugin.settings.tmdbApiKey = value.trim();
						await this.plugin.saveSettings();
					});
			})
			.addButton((button) => {
				button.setButtonText("Test connection").onClick(async () => {
					button.setDisabled(true).setButtonText("Testing…");
					const result = await this.plugin.tmdbService.testApiKey();
					button.setDisabled(false).setButtonText("Test connection");
					new Notice(result.ok ? "Connected to TMDB successfully." : result.message);
				});
			});

		new Setting(containerEl)
			.setName("Library folder")
			.setDesc(
				"Where your movie and TV notes live in the vault. Created automatically the first time you add something."
			)
			.addText((text) =>
				text
					.setPlaceholder(DEFAULT_SETTINGS.libraryRootFolder)
					.setValue(this.plugin.settings.libraryRootFolder)
					.onChange(async (value) => {
						this.plugin.settings.libraryRootFolder =
							value.trim() || DEFAULT_SETTINGS.libraryRootFolder;
						await this.plugin.saveSettings();
					})
			);

		new Setting(containerEl)
			.setName("Organize into Movies / TV Shows subfolders")
			.setDesc(
				'When on, notes are split into "Movies" and "TV Shows" subfolders inside your library folder. ' +
					"When off, everything is stored directly in the library folder."
			)
			.addToggle((toggle) =>
				toggle.setValue(this.plugin.settings.organizeSubfolders).onChange(async (value) => {
					this.plugin.settings.organizeSubfolders = value;
					await this.plugin.saveSettings();
				})
			);

		new Setting(containerEl)
			.setName("Detail view mode")
			.setDesc("How clicking a poster opens its details.")
			.addDropdown((dropdown) =>
				dropdown
					.addOption("tab", "Workspace tab")
					.addOption("modal", "Modal")
					.setValue(this.plugin.settings.detailViewMode)
					.onChange(async (value) => {
						this.plugin.settings.detailViewMode = value === "modal" ? "modal" : "tab";
						await this.plugin.saveSettings();
					})
			);

		containerEl.createEl("p", {
			text: "This product uses the TMDB API but is not endorsed or certified by TMDB.",
			cls: "setting-item-description",
		});
	}
}
