import { ItemView, Notice, ViewStateResult, WorkspaceLeaf } from "obsidian";
import type { LibraryRepository } from "../data/library-repository";
import type { MediaEntry } from "../data/models";
import {
	getVisibleEntries,
	LIBRARY_TABS,
	LibraryTab,
	SORT_OPTIONS,
	SortOption,
} from "./library-filters";
import { renderMediaCard } from "./media-card";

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
	private sortOption: SortOption = "recently-added";

	private gridEl: HTMLElement | null = null;
	private unsubscribe: (() => void) | null = null;

	constructor(
		leaf: WorkspaceLeaf,
		private readonly repository: LibraryRepository,
		private readonly onAddClick: () => void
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
		this.unsubscribe = this.repository.onChange(() => this.renderGridOnly());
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
		this.renderTabs(container);

		this.gridEl = container.createDiv({ cls: "cinevault-grid" });
		this.renderGridOnly();
	}

	private renderHeader(container: HTMLElement): void {
		const header = container.createDiv({ cls: "cinevault-library-header" });
		header.createEl("h2", { text: "My Library" });

		const controls = header.createDiv({ cls: "cinevault-library-controls" });

		const addBtn = controls.createEl("button", { text: "+ Add", cls: "mod-cta" });
		addBtn.addEventListener("click", () => this.onAddClick());

		const searchInput = controls.createEl("input", { cls: "cinevault-library-search" });
		searchInput.type = "text";
		searchInput.placeholder = "Search your library…";
		searchInput.value = this.searchQuery;
		searchInput.addEventListener("input", () => {
			this.searchQuery = searchInput.value;
			this.renderGridOnly();
		});

		const sortSelect = controls.createEl("select", { cls: "cinevault-library-sort" });
		for (const opt of SORT_OPTIONS) {
			const optionEl = sortSelect.createEl("option", { text: opt.label });
			optionEl.value = opt.id;
		}
		sortSelect.value = this.sortOption;
		sortSelect.addEventListener("change", () => {
			this.sortOption = sortSelect.value as SortOption;
			this.renderGridOnly();
		});
	}

	private renderTabs(container: HTMLElement): void {
		const tabsEl = container.createDiv({ cls: "cinevault-library-tabs" });
		for (const tab of LIBRARY_TABS) {
			const btn = tabsEl.createEl("button", { text: tab.label, cls: "cinevault-tab-button" });
			if (tab.id === this.activeTab) btn.addClass("is-active");
			// Full render on tab change, not just the grid: the active tab's
			// visual state lives on these buttons themselves, and this only
			// fires on a discrete click, never mid-keystroke, so there's no
			// focus to lose.
			btn.addEventListener("click", () => {
				this.activeTab = tab.id;
				this.render();
			});
		}
	}

	/** Re-renders just the grid — used for search/sort/data changes so the
	 * search input's focus and cursor position are never disturbed. */
	private renderGridOnly(): void {
		const grid = this.gridEl;
		if (!grid) return;
		grid.empty();

		const allEntries = this.repository.getAll();
		const visible = getVisibleEntries(allEntries, this.activeTab, this.searchQuery, this.sortOption);

		if (allEntries.length === 0) {
			this.renderEmptyState(grid, 'Your library is empty. Click "+ Add" to get started.');
			return;
		}
		if (visible.length === 0) {
			this.renderEmptyState(grid, "No results match your filters.");
			return;
		}

		for (const entry of visible) {
			renderMediaCard(grid, entry, (e) => this.openDetail(e));
		}
	}

	private renderEmptyState(container: HTMLElement, message: string): void {
		container.createEl("p", { text: message, cls: "cinevault-hint cinevault-empty-state" });
	}

	/**
	 * Phase 6 replaces the body of this method with opening a real detail
	 * leaf. Nothing else in this file needs to change when that happens.
	 */
	private openDetail(entry: MediaEntry): void {
		new Notice(`"${entry.title}" — full detail view arrives in Phase 6.`);
	}
}
