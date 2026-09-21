import { App, Modal, Notice } from "obsidian";
import { renderWatchDetailsFields, WatchDetailsValues } from "./watch-details-fields";

/**
 * A thin shell around renderWatchDetailsFields: collects rating/review/date
 * and hands them to whatever the caller wants to do with them. Used by
 * DetailView for both "Edit" (an already-watched entry) and "Mark as
 * Watched" (a watchlist entry) — the two differ only in the initial values
 * and which repository method onSave calls, not in the UI itself.
 */
export class EditWatchDetailsModal extends Modal {
	constructor(
		app: App,
		private readonly heading: string,
		private readonly initial: WatchDetailsValues,
		private readonly getMaxRating: () => number,
		private readonly onSave: (values: WatchDetailsValues) => Promise<void>
	) {
		super(app);
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.createEl("h3", { text: this.heading });

		const fields = renderWatchDetailsFields(contentEl, this.initial, this.getMaxRating());

		const actions = contentEl.createDiv({ cls: "cinevault-confirm-actions" });
		const saveBtn = actions.createEl("button", { text: "Save", cls: "mod-cta" });
		saveBtn.addEventListener("click", async () => {
			saveBtn.disabled = true;
			try {
				await this.onSave(fields.getValues());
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