import { ItemView, Menu, setIcon, setTooltip, ViewStateResult, WorkspaceLeaf } from "obsidian";
import { TmdbClient } from "../api/tmdb-client";
import type { LibraryRepository } from "../data/library-repository";
import type { MediaEntry } from "../data/models";
import { addDays, computeStats, LibraryStats, localToday, STATS_RANGES } from "../data/stats";
import type { TmdbService } from "../api/tmdb-service";
import type { TriviaService } from "../data/trivia";
import { DiscoverTab, TitleRef } from "./DiscoverTab";
import type { CineVaultSettings } from "../settings/settings";
import { VIEW_TYPE_LIBRARY } from "./LibraryView";

export const VIEW_TYPE_DASHBOARD = "cinevault-dashboard-view";

export type DashboardTab = "discover" | "stats";
const TABS: { id: DashboardTab; label: string }[] = [
	{ id: "discover", label: "Discover" },
	{ id: "stats", label: "Stats" },
];

function isDashboardTab(value: unknown): value is DashboardTab {
	return value === "discover" || value === "stats";
}

function formatDate(iso: string, opts: Intl.DateTimeFormatOptions): string {
	return new Date(`${iso}T00:00:00Z`).toLocaleDateString(undefined, { ...opts, timeZone: "UTC" });
}

/** "2026-09" → "September", "2026" → "2026". */
function periodLabel(key: string, length: "long" | "short" | "narrow" = "long"): string {
	return key.length === 4 ? key : formatDate(`${key}-01`, { month: length });
}

/**
 * Discover (what to watch next) and Stats (what you've watched). Opened
 * like the library: one tab, reused if it's already open.
 */
export class DashboardView extends ItemView {
	private tab: DashboardTab = "discover";
	private unsubscribe: (() => void) | null = null;
	private readonly discover: DiscoverTab;

	constructor(
		leaf: WorkspaceLeaf,
		private readonly repository: LibraryRepository,
		tmdbService: TmdbService,
		private readonly trivia: TriviaService,
		private readonly onOpenDetail: (entryId: string) => void,
		onAdd: (title?: TitleRef) => void,
		private readonly getSettings: () => CineVaultSettings,
		private readonly saveSettings: () => Promise<void>
	) {
		super(leaf);
		this.discover = new DiscoverTab(repository, tmdbService, trivia, onOpenDetail, onAdd, () => {
			this.app.workspace.requestSaveLayout();
			this.render();
		});
	}

	getViewType(): string {
		return VIEW_TYPE_DASHBOARD;
	}

	getDisplayText(): string {
		return "CineVault dashboard";
	}

	getIcon(): string {
		return "layout-dashboard";
	}

	getState(): Record<string, unknown> {
		return { tab: this.tab, under2h: this.discover.under2h };
	}

	async setState(state: unknown, result: ViewStateResult): Promise<void> {
		await super.setState(state, result);
		const { tab, under2h } = (state ?? {}) as { tab?: unknown; under2h?: unknown };
		if (typeof under2h === "boolean") this.discover.under2h = under2h;
		if (isDashboardTab(tab)) this.tab = tab;
		this.render();
	}

	async onOpen(): Promise<void> {
		this.unsubscribe = this.repository.onChange(() => {
			this.trivia.clearCache();
			this.render();
		});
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
		container.addClass("cinevault-dashboard-view");

		const header = container.createDiv({ cls: "cinevault-dashboard-header" });
		const nav = header.createDiv({ cls: "cinevault-dashboard-nav" });
		// Swaps this tab back to the library (they share one tab).
		const libraryBtn = nav.createEl("button", { cls: "clickable-icon cinevault-tool-button", attr: { "aria-label": "Library" } });
		setIcon(libraryBtn, "clapperboard");
		setTooltip(libraryBtn, "Library");
		libraryBtn.addEventListener("click", () => void this.leaf.setViewState({ type: VIEW_TYPE_LIBRARY, active: true }));
		this.segmented(nav, "Dashboard section", TABS, this.tab, (id) => {
			this.tab = id;
			this.app.workspace.requestSaveLayout();
			this.render();
		});

		if (this.tab === "stats") {
			const settings = this.getSettings();
			this.segmented(header, "Stats range", STATS_RANGES, settings.statsRange, (id) => {
				settings.statsRange = id;
				void this.saveSettings();
				this.render();
			}).addClass("cinevault-stats-range");
			this.renderStats(container.createDiv({ cls: "cinevault-stats" }));
		} else {
			this.discover.render(container.createDiv({ cls: "cinevault-discover" }));
		}
	}

	private segmented<T extends string>(parent: HTMLElement, label: string, options: { id: T; label: string }[], active: T, onPick: (id: T) => void): HTMLElement {
		const group = parent.createDiv({ cls: "cinevault-segmented", attr: { role: "group", "aria-label": label } });
		for (const opt of options) {
			const btn = group.createEl("button", { text: opt.label, cls: "cinevault-segmented-button" });
			btn.toggleClass("is-active", opt.id === active);
			btn.setAttr("aria-pressed", String(opt.id === active));
			btn.addEventListener("click", () => onPick(opt.id));
		}
		return group;
	}

	private renderStats(container: HTMLElement): void {
		const settings = this.getSettings();
		const today = localToday();
		const stats = computeStats(this.repository.getAll(), settings.statsRange, today, settings.maxRating);

		this.renderTiles(container, stats);
		this.renderHeatmap(container, stats);

		const insights = container.createDiv({ cls: "cinevault-insights" });
		const shown = [
			this.renderBusiestPeriod(insights, stats),
			this.renderTopGenre(insights, stats),
			this.renderRatingSpread(insights, stats, settings.maxRating),
			this.renderTopCreator(insights, stats),
		].filter(Boolean).length;
		if (!shown) {
			insights.createDiv({ cls: "cinevault-insight is-empty", text: "Watch a few more titles to see insights here." });
		}
	}

	private renderTiles(container: HTMLElement, stats: LibraryStats): void {
		const range = this.getSettings().statsRange;
		const tiles = container.createDiv({ cls: "cinevault-stat-tiles" });
		const tile = (value: string, label: string, note?: string) => {
			const el = tiles.createDiv({ cls: "cinevault-stat-tile" });
			el.createDiv({ cls: "cinevault-stat-value", text: value });
			el.createDiv({ cls: "cinevault-stat-label", text: label });
			if (note) el.createDiv({ cls: "cinevault-stat-note", text: note });
		};

		let note: string | undefined;
		if (stats.previous !== null) {
			const diff = stats.watched - stats.previous;
			const period = range === "year" ? "last year" : "the 12 months before";
			note = diff === 0 ? `Same as ${period}` : `${diff > 0 ? "+" : "−"}${Math.abs(diff)} vs ${period}`;
		}
		tile(String(stats.watched), stats.watched === 1 ? "watch" : "watches", note);
		tile(`${stats.hours} h`, "watched");
		tile(stats.avgRating === null ? "–" : `${stats.avgRating.toFixed(1)}★`, "average rating");
		tile(`${stats.longestStreak} ${stats.longestStreak === 1 ? "day" : "days"}`, "longest streak");
	}

	private renderHeatmap(container: HTMLElement, stats: LibraryStats): void {
		const card = container.createDiv({ cls: "cinevault-heatmap-card" });
		const head = card.createDiv({ cls: "cinevault-heatmap-head" });
		head.createSpan({ text: "Watch days" });
		const legend = head.createDiv({ cls: "cinevault-heatmap-legend", attr: { "aria-hidden": "true" } });
		legend.createSpan({ text: "Less" });
		for (let level = 0; level <= 3; level++) legend.createDiv({ cls: "cinevault-heat-cell", attr: { "data-level": String(level) } });
		legend.createSpan({ text: "More" });

		const scroller = card.createDiv({ cls: "cinevault-heatmap-scroll" });
		const months = scroller.createDiv({ cls: "cinevault-heatmap-months", attr: { "aria-hidden": "true" } });
		const grid = scroller.createDiv({ cls: "cinevault-heatmap", attr: { role: "grid", "aria-label": "Watches per day" } });

		// Columns are weeks starting on Sunday; pad the first week up to the start day.
		const { start, end, days } = stats.heatmap;
		const pad = new Date(`${start}T00:00:00Z`).getUTCDay();
		for (let i = 0; i < pad; i++) grid.createDiv({ cls: "cinevault-heat-cell is-pad" });
		let column = 0;
		for (let date = start, i = pad; date <= end; date = addDays(date, 1), i++) {
			column = Math.floor(i / 7);
			if (date.endsWith("-01") || date === start) {
				months.createSpan({ text: formatDate(date, { month: "short" }) }).setCssProps({ "--cv-col": String(column + 1) });
			}
			const watched = days.get(date) ?? [];
			const cell = grid.createDiv({
				cls: "cinevault-heat-cell",
				attr: { "data-level": String(Math.min(watched.length, 3)), "aria-label": `${formatDate(date, { day: "numeric", month: "short" })} · ${watched.length} watched` },
			});
			if (watched.length) {
				cell.setAttrs({ role: "button", tabindex: "0", "data-date": date });
				cell.addClass("is-clickable");
			}
		}
		const columns = column + 1;
		grid.setCssProps({ "--cv-weeks": String(columns) });
		months.setCssProps({ "--cv-weeks": String(columns) });

		const open = (target: EventTarget | null, evt?: MouseEvent) => {
			const date = (target as HTMLElement | null)?.closest<HTMLElement>("[data-date]")?.dataset.date;
			if (date) this.openDayMenu(date, days.get(date) ?? [], target as HTMLElement, evt);
		};
		grid.addEventListener("click", (evt) => open(evt.target, evt));
		grid.addEventListener("keydown", (evt) => {
			if (evt.key === "Enter" || evt.key === " ") {
				evt.preventDefault();
				open(evt.target);
			}
		});

		// Phones and narrow panes scroll sideways: start at today.
		window.requestAnimationFrame(() => (scroller.scrollLeft = scroller.scrollWidth));
	}

	private openDayMenu(date: string, entries: MediaEntry[], cell: HTMLElement, evt?: MouseEvent): void {
		const menu = new Menu();
		menu.addItem((item) => item.setTitle(formatDate(date, { weekday: "long", day: "numeric", month: "long" })).setIsLabel(true));
		for (const entry of entries) {
			menu.addItem((item) => item.setTitle(entry.year ? `${entry.title} (${entry.year})` : entry.title).setIcon(entry.mediaType === "tv" ? "tv" : "film").onClick(() => this.onOpenDetail(entry.id)));
		}
		if (evt) menu.showAtMouseEvent(evt);
		else {
			const rect = cell.getBoundingClientRect();
			menu.showAtPosition({ x: rect.left, y: rect.bottom });
		}
	}

	private insight(container: HTMLElement, lead: string, rest: string): HTMLElement {
		const card = container.createDiv({ cls: "cinevault-insight" });
		const text = card.createDiv({ cls: "cinevault-insight-text" });
		text.createSpan({ text: lead, cls: "cinevault-insight-lead" });
		text.appendText(` ${rest}`);
		return card;
	}

	private renderBusiestPeriod(container: HTMLElement, stats: LibraryStats): boolean {
		const { unit, buckets } = stats.periods;
		if (stats.watched < 3 || buckets.length < 2) return false;
		const top = buckets.reduce((a, b) => (b.count > a.count ? b : a));
		const card = this.insight(container, `${periodLabel(top.key)} was your busiest ${unit},`, `with ${top.count} watched.`);
		const bars = card.createDiv({ cls: "cinevault-bars" });
		for (const b of buckets) {
			const col = bars.createDiv({ cls: "cinevault-bar-col", attr: { "aria-label": `${periodLabel(b.key)}: ${b.count}` } });
			const bar = col.createDiv({ cls: "cinevault-bar" });
			bar.setCssProps({ "--cv-size": `${(b.count / top.count) * 100}%` });
			bar.toggleClass("is-top", b === top);
		}
		const axis = card.createDiv({ cls: "cinevault-bars-axis" });
		axis.createSpan({ text: periodLabel(buckets[0].key, "short") });
		axis.createSpan({ text: periodLabel(buckets[buckets.length - 1].key, "short") });
		return true;
	}

	private renderTopGenre(container: HTMLElement, stats: LibraryStats): boolean {
		const [top] = stats.genres;
		if (!top || stats.watched < 3) return false;
		const rating = top.avgRating === null ? "." : `, rated ${top.avgRating.toFixed(1)}★ on average.`;
		const card = this.insight(container, `${top.genre} is your thing:`, `${top.count} watched${rating}`);
		const list = card.createDiv({ cls: "cinevault-hbars" });
		for (const g of stats.genres.slice(0, 3)) {
			const row = list.createDiv({ cls: "cinevault-hbar-row" });
			row.createSpan({ cls: "cinevault-hbar-label", text: g.genre });
			row.createDiv({ cls: "cinevault-hbar-track" }).createDiv({ cls: "cinevault-hbar" }).setCssProps({ "--cv-size": `${(g.count / top.count) * 100}%` });
			row.createSpan({ cls: "cinevault-hbar-count", text: String(g.count) });
		}
		return true;
	}

	private renderRatingSpread(container: HTMLElement, stats: LibraryStats, maxRating: number): boolean {
		if (stats.rated < 5) return false;
		const most = Math.max(...stats.ratingSpread);
		const star = stats.ratingSpread.indexOf(most) + 1;
		const card = this.insight(container, `Most of your ratings are ${star}★`, `(${most} of ${stats.rated}).`);
		const bars = card.createDiv({ cls: "cinevault-bars is-spread" });
		stats.ratingSpread.forEach((count, i) => {
			const col = bars.createDiv({ cls: "cinevault-bar-col", attr: { "aria-label": `${i + 1}★: ${count}` } });
			const bar = col.createDiv({ cls: "cinevault-bar" });
			bar.setCssProps({ "--cv-size": `${(count / most) * 100}%` });
			bar.toggleClass("is-top", i + 1 === star);
		});
		const axis = card.createDiv({ cls: "cinevault-bars-axis is-spread" });
		for (let i = 1; i <= maxRating; i++) axis.createSpan({ text: `${i}★` });
		return true;
	}

	private renderTopCreator(container: HTMLElement, stats: LibraryStats): boolean {
		const top = stats.topCreator;
		if (!top) return false;
		const kinds = new Set(top.entries.map((e) => e.mediaType));
		const [role, titles] = kinds.size > 1 ? ["filmmaker", "titles"] : kinds.has("tv") ? ["creator", "shows"] : ["director", "films"];
		const card = this.insight(container, top.name, `is your most-watched ${role}, with ${top.entries.length} ${titles}.`);
		const row = card.createDiv({ cls: "cinevault-insight-posters" });
		for (const entry of top.entries) {
			const btn = row.createEl("button", { cls: "cinevault-insight-poster", attr: { "aria-label": entry.title } });
			const url = TmdbClient.imageUrl(entry.posterPath, "w92");
			if (url) btn.createEl("img", { attr: { src: url, alt: "" } });
			else btn.setText(entry.title);
			btn.addEventListener("click", () => this.onOpenDetail(entry.id));
		}
		return true;
	}
}
