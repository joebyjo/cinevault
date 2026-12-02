import { App, Modal, setIcon } from "obsidian";
import type { FieldChange } from "../data/metadata";
import type { PlannedEntryChanges } from "../data/metadata-refresh-service";
import { summarizeChange } from "../data/metadata-review";

/**
 * Lists every title a dry-run refresh would change, with a checkbox per title
 * and per field. Everything starts selected; "Apply" hands back only what's
 * still ticked. Titles start collapsed so long libraries stay scannable,
 * especially on phones.
 */
export class MetadataReviewModal extends Modal {
	/** entryId → selected field ids. */
	private readonly selected = new Map<string, Set<string>>();
	private showField = "all";
	private listEl!: HTMLElement;
	private applyBtn!: HTMLButtonElement;
	private readonly titleBoxes = new Map<string, HTMLInputElement>();

	constructor(
		app: App,
		private readonly planned: PlannedEntryChanges[],
		private readonly onApply: (selection: PlannedEntryChanges[]) => void
	) {
		super(app);
		for (const p of planned) this.selected.set(p.entryId, new Set(p.changes.map((c) => c.fieldId)));
	}

	onOpen(): void {
		this.modalEl.addClass("cinevault-review-modal");
		this.setTitle(`${this.planned.length} ${this.planned.length === 1 ? "title has" : "titles have"} updates`);
		const { contentEl } = this;

		const toolbar = contentEl.createDiv({ cls: "cinevault-review-toolbar" });
		const fieldLabels = new Map<string, string>();
		this.planned.forEach((p) => p.changes.forEach((c) => fieldLabels.set(c.fieldId, c.label)));
		const show = toolbar.createEl("select", { cls: "dropdown", attr: { "aria-label": "Show changes to" } });
		show.createEl("option", { text: "All fields", value: "all" });
		for (const [id, label] of [...fieldLabels].sort((a, b) => a[1].localeCompare(b[1]))) show.createEl("option", { text: label, value: id });
		show.addEventListener("change", () => {
			this.showField = show.value;
			this.renderList();
		});

		const bulk = toolbar.createDiv({ cls: "cinevault-review-bulk" });
		bulk.createEl("button", { text: "Select all" }).addEventListener("click", () => this.setVisible(true));
		bulk.createEl("button", { text: "Select none" }).addEventListener("click", () => this.setVisible(false));

		this.listEl = contentEl.createDiv({ cls: "cinevault-review-list" });

		const footer = contentEl.createDiv({ cls: "cinevault-review-footer" });
		footer.createEl("button", { text: "Cancel" }).addEventListener("click", () => this.close());
		this.applyBtn = footer.createEl("button", { cls: "mod-cta" });
		this.applyBtn.addEventListener("click", () => {
			const selection = this.planned
				.map((p) => ({ ...p, changes: p.changes.filter((c) => this.selected.get(p.entryId)?.has(c.fieldId)) }))
				.filter((p) => p.changes.length);
			this.close();
			this.onApply(selection);
		});

		this.renderList();
	}

	onClose(): void {
		this.contentEl.empty();
	}

	private visibleChanges(p: PlannedEntryChanges): FieldChange[] {
		return this.showField === "all" ? p.changes : p.changes.filter((c) => c.fieldId === this.showField);
	}

	private renderList(): void {
		this.listEl.empty();
		this.titleBoxes.clear();
		for (const p of this.planned) {
			const changes = this.visibleChanges(p);
			if (!changes.length) continue;
			const sel = this.selected.get(p.entryId)!;

			const item = this.listEl.createEl("details", { cls: "cinevault-review-item" });
			const summary = item.createEl("summary");
			setIcon(summary.createSpan({ cls: "cinevault-review-chevron" }), "chevron-right");
			const titleBox = summary.createEl("input", { attr: { type: "checkbox", "aria-label": `Apply all changes to ${p.title}` } });
			this.titleBoxes.set(p.entryId, titleBox);
			// Ticking the title box shouldn't also expand/collapse the row.
			titleBox.addEventListener("click", (evt) => evt.stopPropagation());
			titleBox.addEventListener("change", () => {
				changes.forEach((c) => (titleBox.checked ? sel.add(c.fieldId) : sel.delete(c.fieldId)));
				item.querySelectorAll<HTMLInputElement>("input.cinevault-review-field-box").forEach((b) => (b.checked = titleBox.checked));
				this.updateCounts();
			});
			const text = summary.createDiv({ cls: "cinevault-review-item-text" });
			text.createDiv({ text: p.title, cls: "cinevault-review-item-title" });
			text.createDiv({ text: changes.map((c) => c.label).join(", "), cls: "cinevault-review-item-fields" });

			for (const change of changes) {
				const row = item.createEl("label", { cls: "cinevault-review-field" });
				const box = row.createEl("input", { cls: "cinevault-review-field-box", attr: { type: "checkbox" } });
				box.checked = sel.has(change.fieldId);
				box.addEventListener("change", () => {
					box.checked ? sel.add(change.fieldId) : sel.delete(change.fieldId);
					this.updateCounts();
				});
				const s = summarizeChange(change.before, change.after);
				const body = row.createDiv({ cls: "cinevault-review-field-body" });
				body.createSpan({ text: change.label, cls: "cinevault-review-field-label" });
				body.createSpan({ text: s.text, cls: "cinevault-review-field-summary" });
				if (s.detail) {
					const more = body.createEl("details", { cls: "cinevault-review-detail" });
					more.createEl("summary", { text: "Show before / after" });
					more.createDiv({ text: s.detail.before, cls: "cinevault-review-before" });
					more.createDiv({ text: s.detail.after, cls: "cinevault-review-after" });
				}
			}
		}
		if (!this.listEl.childElementCount) this.listEl.createDiv({ text: "No changes to show.", cls: "cinevault-hint" });
		this.updateCounts();
	}

	private setVisible(on: boolean): void {
		for (const p of this.planned) {
			const sel = this.selected.get(p.entryId)!;
			this.visibleChanges(p).forEach((c) => (on ? sel.add(c.fieldId) : sel.delete(c.fieldId)));
		}
		this.renderList();
	}

	private updateCounts(): void {
		let total = 0;
		for (const p of this.planned) {
			const sel = this.selected.get(p.entryId)!;
			total += sel.size;
			const box = this.titleBoxes.get(p.entryId);
			if (!box) continue;
			const visible = this.visibleChanges(p);
			const on = visible.filter((c) => sel.has(c.fieldId)).length;
			box.checked = on === visible.length;
			box.indeterminate = on > 0 && on < visible.length;
		}
		this.applyBtn.setText(total ? `Apply ${total} ${total === 1 ? "change" : "changes"}` : "Nothing selected");
		this.applyBtn.disabled = total === 0;
	}
}
