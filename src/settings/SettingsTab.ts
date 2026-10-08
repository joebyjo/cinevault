import { App, Notice, PluginSettingTab, Setting } from "obsidian";
import type CineVaultPlugin from "../../main";
import { DEFAULT_SETTINGS } from "./settings";
import { isValidMaxRating, MAX_MAX_RATING, MIN_MAX_RATING } from "../data/models";
import { sanitizePathSegment } from "../data/vault-store";
import { ConfirmModal } from "../ui/ConfirmModal";

export class CineVaultSettingTab extends PluginSettingTab {
	plugin: CineVaultPlugin;

	constructor(app: App, plugin: CineVaultPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();

		// containerEl.createEl("h2", { text: "CineVault" });

		// ─────────────────────────────────────────────
		// Integrations
		// ─────────────────────────────────────────────

		containerEl.createEl("h3", { text: "Integrations" });

		let refreshMetadataEnabled = Boolean(this.plugin.settings.tmdbApiKey);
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

					new Notice(
						result.ok
							? "Connected to TMDB successfully."
							: result.message
					);
				});
			});

		new Setting(containerEl)
			.setName("Import from Notion")
			.setDesc("Import entries from the configured Notion database. Existing library entries are left unchanged.")
			.addButton((button) => button.setButtonText("Import").onClick(() => void this.plugin.importFromNotion()));

		new Setting(containerEl)
			.setName("Migrate full library")
			.setDesc("Update all CineVault notes to the current format without removing custom frontmatter or marked note content.")
			.addButton((button) => button.setButtonText("Migrate…").setWarning().onClick(() => {
				new ConfirmModal(
					this.app,
					"Migrate full library?",
					"This updates every recognizable CineVault note. Unknown frontmatter, reviews, and watch logs are preserved.",
					"Migrate library",
					() => this.plugin.migrateLibrary(refreshMetadataEnabled)
				).open();
			}));

		new Setting(containerEl)
			.setName("Also refresh metadata from TMDB")
			.setDesc(this.plugin.settings.tmdbApiKey ? "Refresh TMDB-owned fields after schema migration." : "Set a TMDB API key to enable metadata refresh.")
			.addToggle((toggle) => toggle.setValue(refreshMetadataEnabled).setDisabled(!this.plugin.settings.tmdbApiKey).onChange((value) => { refreshMetadataEnabled = value; }));

		new Setting(containerEl)
			.setName("Preview metadata changes")
			.setDesc("Fetch TMDB data and report changes without writing notes.")
			.addButton((button) => button.setButtonText("Preview…").onClick(() => void this.plugin.previewMetadataRefresh()));

		new Setting(containerEl)
			.setName("Notion integration token")
			.setDesc(
				"Optional secret used by the Notion import button. It stays in this plugin's settings."
			)
			.addText((text) => {
				text.inputEl.type = "password";
				text.inputEl.style.width = "24em";
				text
					.setPlaceholder("Paste your Notion token")
					.setValue(this.plugin.settings.notionApiToken)
					.onChange(async (value) => {
						this.plugin.settings.notionApiToken = value.trim();
						await this.plugin.saveSettings();
					});
			});

		new Setting(containerEl)
			.setName("Notion database ID")
			.setDesc(
				"The ID of the Notion database containing your movie and TV entries."
			)
			.addText((text) => {
				text
					.setPlaceholder("Notion database ID")
					.setValue(this.plugin.settings.notionDatabaseId)
					.onChange(async (value) => {
						this.plugin.settings.notionDatabaseId = value.trim();
						await this.plugin.saveSettings();
					});
			});



		// ─────────────────────────────────────────────
		// Library
		// ─────────────────────────────────────────────

		containerEl.createEl("h3", { text: "Library" });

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
				'When on, notes are split into "Movies" and "TV Shows" (or your custom names below) subfolders ' +
				"inside your library folder. When off, everything is stored directly in the library folder."
			)
			.addToggle((toggle) =>
				toggle.setValue(this.plugin.settings.organizeSubfolders).onChange(async (value) => {
					this.plugin.settings.organizeSubfolders = value;
					await this.plugin.saveSettings();
					this.display(); // redraw to show/hide the folder-name fields below
				})
			);

		if (this.plugin.settings.organizeSubfolders) {
			const folderNameDesc =
				"Changing this only affects notes created from now on — existing notes stay exactly where they are " +
				"and are still found correctly, since CineVault reads its whole library folder regardless of subfolder names.";

			new Setting(containerEl)
				.setName("Movies folder name")
				.setDesc(folderNameDesc)
				.addText((text) =>
					text
						.setPlaceholder(DEFAULT_SETTINGS.moviesFolderName)
						.setValue(this.plugin.settings.moviesFolderName)
						.onChange(async (value) => {
							await this.saveFolderName(text.inputEl, value, "moviesFolderName");
						})
				);

			new Setting(containerEl)
				.setName("TV Shows folder name")
				.setDesc(folderNameDesc)
				.addText((text) =>
					text
						.setPlaceholder(DEFAULT_SETTINGS.tvShowsFolderName)
						.setValue(this.plugin.settings.tvShowsFolderName)
						.onChange(async (value) => {
							await this.saveFolderName(text.inputEl, value, "tvShowsFolderName");
						})
				);
		}

		// ─────────────────────────────────────────────
		// Ratings
		// ─────────────────────────────────────────────

		containerEl.createEl("h3", { text: "Ratings" });

		new Setting(containerEl)
			.setName("Maximum rating")
			.setDesc(
				`The top of your rating scale — always in 0.5 steps from 0.5 up to this (between ${MIN_MAX_RATING} and ${MAX_MAX_RATING}). ` +
				"Changing this only affects ratings you create or edit from now on: existing ratings keep the scale " +
				"they were originally recorded under and are shown that way (e.g. \u2605 4.5/5 next to \u2605 8/10), never rescaled automatically."
			)
			.addText((text) => {
				text.inputEl.type = "number";
				text.inputEl.step = "0.5";
				text.inputEl.min = String(MIN_MAX_RATING);
				text.inputEl.max = String(MAX_MAX_RATING);
				text.setValue(String(this.plugin.settings.maxRating)).onChange(async (value) => {
					const parsed = Number(value);
					if (!isValidMaxRating(parsed)) {
						new Notice(
							`Maximum rating must be a multiple of 0.5 between ${MIN_MAX_RATING} and ${MAX_MAX_RATING}.`
						);
						text.setValue(String(this.plugin.settings.maxRating));
						return;
					}
					this.plugin.settings.maxRating = parsed;
					await this.plugin.saveSettings();
				});
			});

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

		// ─────────────────────────────────────────────
		// About
		// ─────────────────────────────────────────────

		// containerEl.createEl("h3", { text: "About" });

		containerEl.createEl("p", {
			text: "This product uses the TMDB API but is not endorsed or certified by TMDB.",
			cls: "setting-item-description",
		});
	}

	/**
	 * Sanitizes a folder-name field's input, saves it, and reflects
	 * the sanitized value back into the UI when necessary.
	 */
	private async saveFolderName(
		inputEl: HTMLInputElement,
		rawValue: string,
		key: "moviesFolderName" | "tvShowsFolderName"
	): Promise<void> {
		const fallback = DEFAULT_SETTINGS[key];
		const sanitized = sanitizePathSegment(rawValue, fallback);

		this.plugin.settings[key] = sanitized;
		await this.plugin.saveSettings();

		if (sanitized !== rawValue.trim()) {
			inputEl.value = sanitized;
			new Notice('Folder names can\'t contain \\ / : * ? " < > | — cleaned up automatically.');
		}

		if (this.plugin.settings.moviesFolderName === this.plugin.settings.tvShowsFolderName) {
			new Notice("Movies and TV Shows folder names are the same — they'll share one folder.");
		}
	}
}
