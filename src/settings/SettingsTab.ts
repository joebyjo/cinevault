import { App, ButtonComponent, Notice, PluginSettingTab, Setting } from "obsidian";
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
		containerEl.addClass("cinevault-settings");

		this.renderGettingStarted(containerEl);
		this.renderDisplay(containerEl);
		this.renderStorage(containerEl);
		this.renderMetadata(containerEl);
		this.renderImportExport(containerEl);
		this.renderMaintenance(containerEl);

		containerEl.createEl("p", {
			text: "This product uses the TMDB API but is not endorsed or certified by TMDB.",
			cls: "setting-item-description cinevault-settings-footer",
		});
	}

	private section(containerEl: HTMLElement, name: string, desc: string): void {
		new Setting(containerEl).setName(name).setDesc(desc).setHeading();
	}

	private renderGettingStarted(containerEl: HTMLElement): void {
		this.section(containerEl, "Getting started", "The one thing CineVault needs to work.");

		const keySetting = new Setting(containerEl)
			.setName("TMDB API key")
			.setDesc("Needed for search and metadata. Get a free key at themoviedb.org/settings/api.")
			.addText((text) => {
				text.inputEl.type = "password";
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
					status.setText(result.ok ? "✓ Connected to TMDB." : `✗ ${result.message}`);
					status.toggleClass("is-ok", result.ok);
					status.toggleClass("is-error", !result.ok);
				});
			});
		const status = keySetting.descEl.createDiv({ cls: "cinevault-settings-status" });
	}

	private renderDisplay(containerEl: HTMLElement): void {
		this.section(containerEl, "Display", "How your library looks and behaves.");

		new Setting(containerEl)
			.setName("Open details in")
			.setDesc("What happens when you click a poster.")
			.addDropdown((dropdown) =>
				dropdown
					.addOption("tab", "New tab")
					.addOption("modal", "Pop-up")
					.setValue(this.plugin.settings.detailViewMode)
					.onChange(async (value) => {
						this.plugin.settings.detailViewMode = value === "modal" ? "modal" : "tab";
						await this.plugin.saveSettings();
					})
			);

		new Setting(containerEl)
			.setName("Maximum rating")
			.setDesc(
				`Top of your rating scale, in 0.5 steps (${MIN_MAX_RATING}–${MAX_MAX_RATING}). ` +
				"Only affects new ratings. Existing ratings keep their scale."
			)
			.addText((text) => {
				text.inputEl.type = "number";
				text.inputEl.step = "0.5";
				text.inputEl.min = String(MIN_MAX_RATING);
				text.inputEl.max = String(MAX_MAX_RATING);
				text.setValue(String(this.plugin.settings.maxRating)).onChange(async (value) => {
					const parsed = Number(value);
					if (!isValidMaxRating(parsed)) {
						new Notice(`Maximum rating must be a multiple of 0.5 between ${MIN_MAX_RATING} and ${MAX_MAX_RATING}.`);
						text.setValue(String(this.plugin.settings.maxRating));
						return;
					}
					this.plugin.settings.maxRating = parsed;
					await this.plugin.saveSettings();
				});
			});
	}

	private renderStorage(containerEl: HTMLElement): void {
		this.section(containerEl, "Library storage", "Where notes are saved. Changes only apply to new notes.");

		new Setting(containerEl)
			.setName("Library folder")
			.setDesc("Created automatically the first time you add something.")
			.addText((text) =>
				text
					.setPlaceholder(DEFAULT_SETTINGS.libraryRootFolder)
					.setValue(this.plugin.settings.libraryRootFolder)
					.onChange(async (value) => {
						this.plugin.settings.libraryRootFolder = value.trim() || DEFAULT_SETTINGS.libraryRootFolder;
						await this.plugin.saveSettings();
					})
			);

		new Setting(containerEl)
			.setName("Split movies and TV")
			.setDesc("Store movies and TV shows in separate subfolders inside the library folder.")
			.addToggle((toggle) =>
				toggle.setValue(this.plugin.settings.organizeSubfolders).onChange(async (value) => {
					this.plugin.settings.organizeSubfolders = value;
					await this.plugin.saveSettings();
					this.display(); // show/hide the folder-name fields
				})
			);

		if (!this.plugin.settings.organizeSubfolders) return;
		const folderNameDesc = "Existing notes stay where they are and are still found.";
		for (const [key, name] of [["moviesFolderName", "Movies folder"], ["tvShowsFolderName", "TV shows folder"]] as const) {
			new Setting(containerEl)
				.setName(name)
				.setDesc(folderNameDesc)
				.setClass("cinevault-settings-nested")
				.addText((text) =>
					text
						.setPlaceholder(DEFAULT_SETTINGS[key])
						.setValue(this.plugin.settings[key])
						.onChange(async (value) => this.saveFolderName(text.inputEl, value, key))
				);
		}
	}

	private renderMetadata(containerEl: HTMLElement): void {
		this.section(containerEl, "Metadata", "Movie and TV data fetched from TMDB.");

		new Setting(containerEl)
			.setName("Preview metadata changes")
			.setDesc("Shows what a refresh would change, without editing notes.")
			.addButton((button) => button.setButtonText("Preview…").onClick(() => void this.plugin.refreshLibraryMetadata(true)));

		new Setting(containerEl)
			.setName("Refresh all metadata")
			.setDesc("Fetches TMDB data for every title. Your ratings, dates and notes are never touched.")
			.addButton((button) => button.setButtonText("Refresh…").setWarning().onClick(() => {
				this.confirm("Refresh all metadata?", `This fetches TMDB data for ${this.entryCount()} and updates changed fields.`, "Refresh", () => void this.plugin.refreshLibraryMetadata(false));
			}));
	}

	private renderImportExport(containerEl: HTMLElement): void {
		this.section(containerEl, "Import & export", "Bring entries in from other apps.");

		const notion = containerEl.createEl("details", { cls: "cinevault-settings-group" });
		notion.createEl("summary", { text: "Notion" });

		let importButton: ButtonComponent | null = null;
		const updateImportButton = () =>
			importButton?.setDisabled(!this.plugin.settings.notionApiToken || !this.plugin.settings.notionDatabaseId);

		new Setting(notion)
			.setName("Integration token")
			.setDesc("Stays in this plugin's settings.")
			.addText((text) => {
				text.inputEl.type = "password";
				text
					.setPlaceholder("Paste your Notion token")
					.setValue(this.plugin.settings.notionApiToken)
					.onChange(async (value) => {
						this.plugin.settings.notionApiToken = value.trim();
						await this.plugin.saveSettings();
						updateImportButton();
					});
			});

		new Setting(notion)
			.setName("Database ID")
			.setDesc("The Notion database containing your movie and TV entries.")
			.addText((text) =>
				text
					.setPlaceholder("Notion database ID")
					.setValue(this.plugin.settings.notionDatabaseId)
					.onChange(async (value) => {
						this.plugin.settings.notionDatabaseId = value.trim();
						await this.plugin.saveSettings();
						updateImportButton();
					})
			);

		new Setting(notion)
			.setName("Import from Notion")
			.setDesc("Titles already in your library are left unchanged.")
			.addButton((button) => {
				importButton = button.setButtonText("Import").onClick(() => void this.plugin.importFromNotion());
				updateImportButton();
			});
	}

	private renderMaintenance(containerEl: HTMLElement): void {
		this.section(containerEl, "Maintenance", "Library-wide jobs. You rarely need these.");

		new Setting(containerEl)
			.setName("Update notes to latest format")
			.setDesc("Updates old notes to the current format. Custom frontmatter, reviews and watch logs are kept.")
			.addButton((button) => button.setButtonText("Update…").setWarning().onClick(() => {
				this.confirm("Update notes to latest format?", `This updates ${this.entryCount()} to the current format.`, "Update notes", () => this.plugin.migrateLibrary());
			}));
	}

	private entryCount(): string {
		const n = this.plugin.repository.getAll().length;
		return `${n} ${n === 1 ? "note" : "notes"}`;
	}

	private confirm(title: string, message: string, label: string, onConfirm: () => void | Promise<void>): void {
		new ConfirmModal(this.app, title, message, label, onConfirm).open();
	}

	/** Sanitizes a folder-name field's input, saves it, and reflects the sanitized value back into the UI. */
	private async saveFolderName(
		inputEl: HTMLInputElement,
		rawValue: string,
		key: "moviesFolderName" | "tvShowsFolderName"
	): Promise<void> {
		const sanitized = sanitizePathSegment(rawValue, DEFAULT_SETTINGS[key]);
		this.plugin.settings[key] = sanitized;
		await this.plugin.saveSettings();

		if (sanitized !== rawValue.trim()) {
			inputEl.value = sanitized;
			new Notice('Folder names can\'t contain \\ / : * ? " < > | — cleaned up automatically.');
		}

		if (this.plugin.settings.moviesFolderName === this.plugin.settings.tvShowsFolderName) {
			new Notice("Movies and TV shows folder names are the same — they'll share one folder.");
		}
	}
}
