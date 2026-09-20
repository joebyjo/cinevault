import { App, Modal, Notice } from "obsidian";

export class ConfirmModal extends Modal {
	constructor(
		app: App,
		private readonly title: string,
		private readonly message: string,
		private readonly confirmLabel: string,
		private readonly onConfirm: () => void | Promise<void>
	) {
		super(app);
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.createEl("h3", { text: this.title });
		contentEl.createEl("p", { text: this.message });

		const actions = contentEl.createDiv({ cls: "cinevault-confirm-actions" });

		const cancelBtn = actions.createEl("button", { text: "Cancel" });
		cancelBtn.addEventListener("click", () => this.close());

		const confirmBtn = actions.createEl("button", { text: this.confirmLabel, cls: "mod-warning" });
		confirmBtn.addEventListener("click", async () => {
			confirmBtn.disabled = true;
			try {
				await this.onConfirm();
				this.close();
			} catch (err) {
				confirmBtn.disabled = false;
				new Notice(err instanceof Error ? err.message : "Something went wrong.");
			}
		});
	}

	onClose(): void {
		this.contentEl.empty();
	}
}