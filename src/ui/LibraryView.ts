import { ItemView, Menu, setIcon, setTooltip, ViewStateResult, WorkspaceLeaf } from "obsidian";
import type { LibraryRepository } from "../data/library-repository";
import type { MediaEntry } from "../data/models";
import type { CineVaultSettings } from "../settings/settings";
import {
	collectFacets,
	getVisibleEntries,
	LIBRARY_TABS,
	LibraryFilters,
	LibraryTab,
	SORT_OPTIONS,
} from "./library-filters";
import { renderMediaCard, renderMediaRow } from "./media-card";
import { VIEW_TYPE_DASHBOARD } from "./DashboardView";

export const VIEW_TYPE_LIBRARY = "cinevault-library-view";

function isLibraryTab(value: unknown): value is LibraryTab {
	return typeof value === "string" && LIBRARY_TABS.some((t) => t.id === value);
}

/**
 * The main "browse everything" view: header (title, + Add, search), a tab
 * bar (All/Movies/TV/Watchlist/Watched), and a poster grid. Registered as
 * an ItemView so it behaves like a normal Obsidian tab/pane rather than a
 * modal — see the "detail view as its own tab" decision in ARCHITECTURE.md.
 */
export class LibraryView extends ItemView {
	private activeTab: LibraryTab = "all";
	private searchQuery = "";
	// Filters are per-session; sort and layout persist via settings.
	private filters: LibraryFilters = { genres: [], languages: [] };

	private gridEl: HTMLElement | null = null;
	private chipsEl: HTMLElement | null = null;
	private filterBtn: HTMLButtonElement | null = null;
	private unsubscribe: (() => void) | null = null;

	constructor(
		leaf: WorkspaceLeaf,
		private readonly repository: LibraryRepository,
		private readonly onAddClick: () => void,
		private readonly onOpenDetail: (entryId: string) => void,
		private readonly getSettings: () => CineVaultSettings,
		private readonly saveSettings: () => Promise<void>
	) {
		super(leaf);
	}

	getViewType(): string {
		return VIEW_TYPE_LIBRARY;
	}

	getDisplayText(): string {
		return "CineVault Library";
	}

	getIcon(): string {
		return "clapperboard";
	}

	getState(): Record<string, unknown> {
		return { activeTab: this.activeTab };
	}

	async setState(state: unknown, result: ViewStateResult): Promise<void> {
		await super.setState(state, result);
		const tab = (state as { activeTab?: unknown } | null)?.activeTab;
		if (isLibraryTab(tab)) {
			this.activeTab = tab;
			this.render();
		}
	}

	async onOpen(): Promise<void> {
		// Refresh whenever the repository changes elsewhere (e.g. the Add
		// modal, or a future edit/delete action) while this view is open.
		this.unsubscribe = this.repository.onChange(() => this.refreshResults());
		this.render();
	}

	async onClose(): Promise<void> {
		this.unsubscribe?.();
		this.unsubscribe = null;
	}

	// ==== rendering ==========================================================

	private render(): void {
		const container = this.contentEl;
		container.empty();
		container.addClass("cinevault-library-view");

		this.renderHeader(container);
		this.renderToolbar(container);
		this.chipsEl = container.createDiv({ cls: "cinevault-filter-chips" });
		this.renderTabs(container);

		this.gridEl = container.createDiv();
		this.refreshResults();
	}

	private renderHeader(container: HTMLElement): void {
		const header = container.createDiv({ cls: "cinevault-library-header" });
		header.createEl("h2", { text: "My library" });
		const addBtn = header.createEl("button", { text: "+ Add", cls: "mod-cta" });
		addBtn.addEventListener("click", () => this.onAddClick());
	}

	private renderToolbar(container: HTMLElement): void {
		const settings = this.getSettings();
		const toolbar = container.createDiv({ cls: "cinevault-library-toolbar" });

		const searchInput = toolbar.createEl("input", { cls: "cinevault-library-search" });
		searchInput.type = "search";
		searchInput.placeholder = "Search your library…";
		searchInput.value = this.searchQuery;
		searchInput.addEventListener("input", () => {
			this.searchQuery = searchInput.value;
			this.renderGridOnly();
		});

		const tools = toolbar.createDiv({ cls: "cinevault-library-tools" });

		this.filterBtn = this.toolButton(tools, "filter", "Filter", (evt) => this.openFilterMenu(evt));

		const sortBtn = this.toolButton(tools, "arrow-down-wide-narrow", "Sort", (evt) => this.openSortMenu(evt, updateSort));
		const updateSort = () => {
			const label = SORT_OPTIONS.find((o) => o.id === settings.librarySort)?.label ?? "";
			setIcon(sortBtn, settings.librarySortReversed ? "arrow-up-narrow-wide" : "arrow-down-wide-narrow");
			setTooltip(sortBtn, `Sort: ${label}${settings.librarySortReversed ? " (reversed)" : ""}`);
			sortBtn.setAttr("aria-label", `Sort: ${label}`);
		};
		updateSort();

		const layout = tools.createDiv({ cls: "cinevault-layout-toggle", attr: { role: "group", "aria-label": "Layout" } });
		for (const [id, icon, label] of [["grid", "layout-grid", "Grid view"], ["list", "list", "List view"]] as const) {
			const btn = this.toolButton(layout, icon, label, () => {
				settings.libraryLayout = id;
				void this.saveSettings();
				layout.querySelectorAll("button").forEach((b) => b.toggleClass("is-active", b === btn));
				this.renderGridOnly();
			});
			btn.toggleClass("is-active", settings.libraryLayout === id);
			btn.setAttr("aria-pressed", String(settings.libraryLayout === id));
		}

		// The dashboard takes over this same tab; its own Library button swaps back.
		this.toolButton(tools, "layout-dashboard", "Dashboard", () => void this.leaf.setViewState({ type: VIEW_TYPE_DASHBOARD, active: true }));

		// Phones hide the header to save height, so + Add lives here (CSS shows it only on phones).
		this.toolButton(tools, "plus", "Add", () => this.onAddClick()).addClass("cinevault-add-tool", "mod-cta");
	}

	private openSortMenu(evt: MouseEvent, onChange: () => void): void {
		const settings = this.getSettings();
		const apply = () => {
			void this.saveSettings();
			onChange();
			this.renderGridOnly();
		};
		const menu = new Menu();
		for (const opt of SORT_OPTIONS) {
			menu.addItem((item) => item.setTitle(opt.label).setChecked(settings.librarySort === opt.id).onClick(() => {
				settings.librarySort = opt.id;
				apply();
			}));
		}
		menu.addSeparator();
		menu.addItem((item) => item.setTitle("Reverse order").setIcon("arrow-up-down").setChecked(settings.librarySortReversed).onClick(() => {
			settings.librarySortReversed = !settings.librarySortReversed;
			apply();
		}));
		menu.showAtMouseEvent(evt);
	}

	private toolButton(parent: HTMLElement, icon: string, label: string, onClick: (evt: MouseEvent) => void): HTMLButtonElement {
		const btn = parent.createEl("button", { cls: "clickable-icon cinevault-tool-button", attr: { "aria-label": label } });
		if (icon) setIcon(btn, icon);
		setTooltip(btn, label);
		btn.addEventListener("click", onClick);
		return btn;
	}

	private openFilterMenu(evt: MouseEvent): void {
		const { genres, languages } = collectFacets(this.repository.getAll());
		const menu = new Menu();
		const section = (title: string, values: { id: string; label: string }[], selected: string[]) => {
			menu.addItem((item) => item.setTitle(title).setDisabled(true));
			if (!values.length) menu.addItem((item) => item.setTitle("None in your library yet").setDisabled(true));
			for (const v of values) {
				menu.addItem((item) =>
					item.setTitle(v.label).setChecked(selected.includes(v.id)).onClick(() => {
						const i = selected.indexOf(v.id);
						if (i >= 0) selected.splice(i, 1); else selected.push(v.id);
						this.refreshResults();
					})
				);
			}
		};
		section("Genre", genres.map((g) => ({ id: g, label: g })), this.filters.genres);
		menu.addSeparator();
		section("Language", languages.map((l) => ({ id: l.iso, label: l.label })), this.filters.languages);
		if (this.activeFilterCount()) {
			menu.addSeparator();
			menu.addItem((item) => item.setTitle("Clear filters").setIcon("x").onClick(() => this.clearFilters()));
		}
		menu.showAtMouseEvent(evt);
	}

	private activeFilterCount(): number {
		return this.filters.genres.length + this.filters.languages.length;
	}

	private clearFilters(): void {
		this.filters = { genres: [], languages: [] };
		this.refreshResults();
	}

	/** Updates the filter badge, chips and results without touching the search input. */
	private refreshResults(): void {
		const count = this.activeFilterCount();
		this.filterBtn?.toggleClass("is-active", count > 0);
		this.filterBtn?.setAttr("data-count", count ? String(count) : null);
		this.renderChips();
		this.renderGridOnly();
	}

	private renderChips(): void {
		const chips = this.chipsEl;
		if (!chips) return;
		chips.empty();
		if (!this.activeFilterCount()) return;

		const langLabels = new Map(collectFacets(this.repository.getAll()).languages.map((l) => [l.iso, l.label]));
		const chip = (label: string, list: string[], value: string) => {
			const el = chips.createEl("button", { cls: "cinevault-chip", attr: { "aria-label": `Remove filter ${label}` } });
			el.createSpan({ text: label });
			setIcon(el.createSpan({ cls: "cinevault-chip-x" }), "x");
			el.addEventListener("click", () => {
				list.splice(list.indexOf(value), 1);
				this.refreshResults();
			});
		};
		this.filters.genres.forEach((g) => chip(g, this.filters.genres, g));
		this.filters.languages.forEach((l) => chip(langLabels.get(l) ?? l, this.filters.languages, l));
		const clear = chips.createEl("button", { text: "Clear all", cls: "cinevault-chip-clear" });
		clear.addEventListener("click", () => this.clearFilters());
	}

	private renderTabs(container: HTMLElement): void {
		const tabsEl = container.createDiv({ cls: "cinevault-library-tabs" });
		for (const tab of LIBRARY_TABS) {
			const btn = tabsEl.createEl("button", { text: tab.label, cls: "cinevault-tab-button" });
			if (tab.id === this.activeTab) btn.addClass("is-active");
			// Full render on tab change: the active state lives on these buttons,
			// and a click never interrupts typing.
			btn.addEventListener("click", () => {
				this.activeTab = tab.id;
				this.render();
			});
		}
	}

	/** Re-renders just the results — used for search/sort/filter/data changes so the
	 * search input's focus and cursor position are never disturbed. */
	private renderGridOnly(): void {
		const grid = this.gridEl;
		if (!grid) return;
		grid.empty();
		const settings = this.getSettings();
		const isList = settings.libraryLayout === "list";
		grid.className = isList ? "cinevault-list" : "cinevault-grid";

		const allEntries = this.repository.getAll();
		const visible = getVisibleEntries(allEntries, {
			tab: this.activeTab,
			query: this.searchQuery,
			sort: settings.librarySort,
			reversed: settings.librarySortReversed,
			filters: this.filters,
		});

		if (allEntries.length === 0) {
			this.renderEmptyState(grid, 'Your library is empty. Click "+ Add" to get started.');
			return;
		}
		if (visible.length === 0) {
			this.renderEmptyState(grid, "No results match your filters.");
			return;
		}

		const render = isList ? renderMediaRow : renderMediaCard;
		for (const entry of visible) render(grid, entry, (e) => this.openDetail(e));
	}

	private renderEmptyState(container: HTMLElement, message: string): void {
		container.createEl("p", { text: message, cls: "cinevault-hint cinevault-empty-state" });
	}

	private openDetail(entry: MediaEntry): void {
		this.onOpenDetail(entry.id);
	}
}
