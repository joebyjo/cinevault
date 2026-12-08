/** A row of buttons where one is selected (Discover / Stats, This year / 12 months / All time…). */
export function renderSegmented<T extends string>(parent: HTMLElement, label: string, options: { id: T; label: string }[], active: T, onPick: (id: T) => void): HTMLElement {
	const group = parent.createDiv({ cls: "cinevault-segmented", attr: { role: "group", "aria-label": label } });
	for (const opt of options) {
		const btn = group.createEl("button", { text: opt.label, cls: "cinevault-segmented-button" });
		btn.toggleClass("is-active", opt.id === active);
		btn.setAttr("aria-pressed", String(opt.id === active));
		btn.addEventListener("click", () => onPick(opt.id));
	}
	return group;
}
