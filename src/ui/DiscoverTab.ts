import { Notice, setIcon } from "obsidian";
import { TmdbClient } from "../api/tmdb-client";
import type { TmdbService } from "../api/tmdb-service";
import type { TMDBSimilarTitle } from "../api/tmdb-types";
import { becauseYouWatchedSources, pickTonight } from "../data/discover";
import { DuplicateEntryError, LibraryRepository } from "../data/library-repository";
import type { MediaEntry } from "../data/models";
import { localToday } from "../data/stats";
import type { TriviaService } from "../data/trivia";
import { renderPosterRow, PosterRowActions } from "./poster-row";

export type TitleRef = Pick<TMDBSimilarTitle, "tmdbId" | "mediaType">;

/**
 * The dashboard's Discover tab. Lives as long as the dashboard view, so
 * Shuffle presses and the current pick survive re-renders (which happen on
 * every library change).
 */
export class DiscoverTab {
	under2h = false;
	private pickShuffles = 0;
	private pickId: string | null = null;
	private pickSeed = "";
	private sourceShuffles = 0;

	constructor(
		private readonly repository: LibraryRepository,
		private readonly tmdbService: TmdbService,
		private readonly trivia: TriviaService,
		private readonly onOpenDetail: (entryId: string) => void,
		private readonly onAdd: (title?: TitleRef) => void,
		private readonly onChange: () => void
	) {}

	render(container: HTMLElement): void {
		const entries = this.repository.getAll();
		this.renderTonight(container, entries);
		this.renderBecauseYouWatched(container, entries);
	}

	/** + on a poster: fetch details and add straight to the watchlist. */
	private readonly posterActions: PosterRowActions = {
		isInLibrary: (t) => this.repository.isInLibrary(t.mediaType, t.tmdbId),
		open: (t) => {
			const owned = this.repository.getByMedia(t.mediaType, t.tmdbId);
			if (owned) this.onOpenDetail(owned.id);
			else this.onAdd(t);
		},
		quickAdd: async (t) => {
			try {
				const details = await this.tmdbService.getDetails(t.tmdbId, t.mediaType);
				await this.repository.addToWatchlist(details);
				new Notice(`Added ${details.title} to your watchlist.`);
			} catch (err) {
				if (!(err instanceof DuplicateEntryError)) throw err;
			}
		},
	};

	// ---- tonight's pick -----------------------------------------------------

	/** Keeps the current pick across re-renders unless Shuffle, the date or the filter changed it, or it left the watchlist. */
	private currentPick(entries: MediaEntry[]): MediaEntry | null {
		const seed = `${localToday()}:${this.pickShuffles}:${this.under2h}`;
		const kept = this.pickId ? entries.find((e) => e.id === this.pickId) : undefined;
		if (seed === this.pickSeed && kept?.status === "watchlist") return kept;
		this.pickSeed = seed;
		const pick = pickTonight(entries, seed, { under2h: this.under2h });
		this.pickId = pick?.id ?? null;
		return pick;
	}

	private renderTonight(container: HTMLElement, entries: MediaEntry[]): void {
		const card = container.createDiv({ cls: "cinevault-tonight" });
		const pick = this.currentPick(entries);
		const watchlistSize = entries.filter((e) => e.status === "watchlist").length;

		if (!watchlistSize) {
			const empty = card.createDiv({ cls: "cinevault-tonight-info" });
			empty.createDiv({ cls: "cinevault-tonight-label", text: "Tonight's pick" });
			empty.createDiv({ text: "Add titles to your watchlist to get a pick here." });
			empty.createDiv({ cls: "cinevault-tonight-actions" }).createEl("button", { text: "Add a title", cls: "mod-cta" }).addEventListener("click", () => this.onAdd());
			return;
		}

		if (pick) {
			const poster = card.createEl("button", { cls: "cinevault-tonight-poster", attr: { "aria-label": `Open ${pick.title}` } });
			const url = TmdbClient.imageUrl(pick.posterPath, "w342");
			if (url) poster.createEl("img", { attr: { src: url, alt: "" } });
			else poster.createDiv({ cls: "cinevault-poster-placeholder", text: "🎬" });
			poster.addEventListener("click", () => this.onOpenDetail(pick.id));
		}

		const info = card.createDiv({ cls: "cinevault-tonight-info" });
		info.createDiv({ cls: "cinevault-tonight-label", text: "Tonight's pick from your watchlist" });
		if (pick) {
			info.createEl("h3", { cls: "cinevault-tonight-title", text: pick.title });
			info.createDiv({ cls: "cinevault-tonight-meta", text: this.metaLine(pick) });
		} else {
			info.createDiv({ cls: "cinevault-tonight-meta", text: "Nothing on your watchlist is 2 hours or under." });
		}

		const actions = info.createDiv({ cls: "cinevault-tonight-actions" });
		if (pick) actions.createEl("button", { text: "Open", cls: "mod-cta" }).addEventListener("click", () => this.onOpenDetail(pick.id));
		if (watchlistSize > 1) {
			const shuffle = actions.createEl("button");
			setIcon(shuffle.createSpan({ cls: "cinevault-button-icon" }), "shuffle");
			shuffle.appendText("Shuffle");
			shuffle.addEventListener("click", () => {
				this.pickShuffles++;
				this.onChange();
			});
		}
		const short = actions.createEl("button", { text: "Under 2h", cls: "cinevault-toggle-button" });
		short.toggleClass("is-active", this.under2h);
		short.setAttr("aria-pressed", String(this.under2h));
		short.addEventListener("click", () => {
			this.under2h = !this.under2h;
			this.onChange();
		});

		if (pick) this.renderTrivia(container, pick);
	}

	private metaLine(e: MediaEntry): string {
		const parts: string[] = [];
		if (e.year) parts.push(String(e.year));
		if (e.mediaType === "movie" && e.runtime) parts.push(`${Math.floor(e.runtime / 60)}h ${e.runtime % 60}m`);
		if (e.mediaType === "tv") parts.push(e.numberOfSeasons ? `${e.numberOfSeasons} ${e.numberOfSeasons === 1 ? "season" : "seasons"}` : "TV");
		if (e.genres.length) parts.push(e.genres.slice(0, 2).join(", "));
		return parts.join(" · ");
	}

	/** Shown once a fact arrives; hidden when there's none. */
	private renderTrivia(container: HTMLElement, pick: MediaEntry): void {
		const card = container.createDiv({ cls: "cinevault-trivia" });
		card.hide();
		void this.trivia.getFact(pick, this.pickSeed).then((fact) => {
			if (!fact || !card.isConnected) return;
			card.createDiv({ cls: "cinevault-trivia-label", text: `Did you know? · ${pick.title}` });
			card.createDiv({ cls: "cinevault-trivia-text", text: fact.text });
			const source = card.createDiv({ cls: "cinevault-trivia-source", text: fact.source });
			if (fact.url) source.createEl("a", { text: "Read more", href: fact.url });
			card.show();
		});
	}

	// ---- because you watched ------------------------------------------------

	private renderBecauseYouWatched(container: HTMLElement, entries: MediaEntry[]): void {
		const sources = becauseYouWatchedSources(entries);
		if (!sources.length) return;
		const { source, titles } = sources[this.sourceShuffles % sources.length];

		const section = container.createDiv({ cls: "cinevault-discover-section" });
		const head = section.createDiv({ cls: "cinevault-discover-head" });
		const heading = head.createEl("h3");
		heading.appendText("Because you watched ");
		const link = heading.createEl("a", { text: source.title, cls: "cinevault-discover-source", href: "#" });
		link.addEventListener("click", (evt) => {
			evt.preventDefault();
			this.onOpenDetail(source.id);
		});
		if (sources.length > 1) {
			const next = head.createEl("button", { cls: "clickable-icon cinevault-tool-button", attr: { "aria-label": "Another title" } });
			setIcon(next, "shuffle");
			next.addEventListener("click", () => {
				this.sourceShuffles++;
				this.onChange();
			});
		}
		renderPosterRow(section, titles, this.posterActions);
	}
}
