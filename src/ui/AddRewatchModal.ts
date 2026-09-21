import { App, Modal, Notice, Setting } from "obsidian";
import { createRatingInput } from "./rating-input";

export interface RewatchValues {
	date: string;
	rating: number | null;
	note: string;
}

/**
 * Deliberately not built on renderWatchDetailsFields: a rewatch's "note" is
 * a single line appended to the Watch Log, not a full review overwriting
 * the note's Review section, so it gets its own simple text field rather
 * than the multi-line review textarea.
 */
export class AddRewatchModal extends Modal {
	constructor(
		app: App,
		private readonly heading: string,
		private readonly initial: { date: string; rating: number | null },
		private readonly getMaxRating: () => number,
		private readonly onSave: (values: RewatchValues) => Promise<void>
	) {
		super(app);
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.createEl("h3", { text: this.heading });

		let date = this.initial.date;
		let note = "";

		const ratingRow = contentEl.createDiv({ cls: "cinevault-rating-row" });
		ratingRow.createSpan({ text: "Rating", cls: "cinevault-field-label" });
		const ratingController = createRatingInput(ratingRow, {
			initial: this.initial.rating,
			max: this.getMaxRating(),
			onChange: () => {
				/* read on demand via getValue() */
			},
		});

		new Setting(contentEl).setName("Watched on").addText((text) => {
			text.inputEl.type = "date";
			text.setValue(date);
			text.onChange((value) => {
				date = value;
			});
		});

		new Setting(contentEl)
			.setName("Note")
			.setDesc("Optional, one line — added to the Watch Log.")
			.addText((text) => {
				text.onChange((value) => {
					note = value;
				});
			});

		const actions = contentEl.createDiv({ cls: "cinevault-confirm-actions" });
		const saveBtn = actions.createEl("button", { text: "Save", cls: "mod-cta" });
		saveBtn.addEventListener("click", async () => {
			saveBtn.disabled = true;
			try {
				await this.onSave({ date, rating: ratingController.getValue(), note });
				this.close();
			} catch (err) {
				saveBtn.disabled = false;
				new Notice(err instanceof Error ? err.message : "Something went wrong.");
			}
		});
	}

	onClose(): void {
		this.contentEl.empty();
	}
}