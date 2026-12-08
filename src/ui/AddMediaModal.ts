import { App, Modal, Notice, setIcon } from "obsidian";
import { TmdbClient } from "../api/tmdb-client";
import { friendlyTmdbErrorMessage, TmdbService } from "../api/tmdb-service";
import type { TMDBDetails, TMDBSearchResult } from "../api/tmdb-types";
import { parseImdbId } from "../api/imdb";
import { DuplicateEntryError, LibraryRepository } from "../data/library-repository";
import { renderWatchDetailsFields, WatchDetailsFieldsController, WatchDetailsValues } from "./watch-details-fields";

type Screen = "search" | "confirm" | "rate";

function todayIso(): string {
	return new Date().toISOString().slice(0, 10);
}

/**
 * Search TMDB, pick a result, then either add it straight to the
 * Watchlist or mark it Watched (with rating/review/date) — all as one
 * modal with a small internal screen state, rather than three separate
 * modals, so moving between steps doesn't reopen a new dialog each time.
 */
export class AddMediaModal extends Modal {
	private screen: Screen = "search";

	// search screen state
	private query = "";
	private results: TMDBSearchResult[] = [];
	private searching = false;
	private searchError: string | null = null;
	private resultsEl: HTMLElement | null = null;
	private selectedResultIndex = 0;
	private imdbHint: string | null = null;
	private searchRequestSequence = 0;

	// confirm/rate screen state
	private details: TMDBDetails | null = null;
	private loadingDetails = false;

	private watchFields: WatchDetailsFieldsController | null = null;
	private backBtn: HTMLElement | null = null;
	// Captured whenever the user navigates away from the rate screen, so
	// going back to "confirm" and forward to "rate" again doesn't lose
	// what they'd already typed.
	private pendingWatchValues: WatchDetailsValues = { rating: null, review: "", watchedDate: todayIso() };

	constructor(
		app: App,
		private readonly tmdbService: TmdbService,
		private readonly repository: LibraryRepository,
		private readonly getMaxRating: () => number,
		private readonly onOpenDetail: (entryId: string) => void
	) {
		super(app);
	}

	onOpen(): void {
		this.modalEl.addClass("cinevault-modal");
		this.render();
	}

	onClose(): void {
		this.tmdbService.cancelPendingSearch();
		this.contentEl.empty();
	}

	private render(): void {
		const { contentEl } = this;
		contentEl.empty();
		this.backBtn?.remove();
		this.backBtn = null;
		this.resultsEl = null;
		this.watchFields = null;

		if (this.screen === "search") this.renderSearchScreen();
		else if (this.screen === "confirm") this.renderConfirmScreen();
		else this.renderRateScreen();
	}

	private moveSelection(direction: 1 | -1): void {
		if (this.results.length === 0) return;

		this.selectedResultIndex =
			(this.selectedResultIndex + direction + this.results.length) %
			this.results.length;

		this.updateSelectedResult();
	}

	private selectHighlightedResult(): void {
		const result = this.results[this.selectedResultIndex];
		if (!result) return;

		this.selectResult(result);
	}

	private updateSelectedResult(): void {
		const container = this.resultsEl;
		if (!container) return;

		const rows = Array.from(
			container.querySelectorAll<HTMLElement>(".cinevault-result-row")
		);

		rows.forEach((row, index) => {
			row.toggleClass("is-selected", index === this.selectedResultIndex);
		});

		const selectedRow = rows[this.selectedResultIndex];
		selectedRow?.scrollIntoView({
			block: "nearest",
		});
	}

	// ==== search screen =====================================================

	private renderSearchScreen(): void {
		const { contentEl } = this;
		contentEl.createEl("h2", { text: "Add a movie or TV show" });

		const input = contentEl.createEl("input", { cls: "cinevault-search-input" });
		input.type = "text";
		input.placeholder = "Search title or paste an IMDb link...";
		input.value = this.query;

		input.addEventListener("input", () => {
			this.query = input.value;
			this.runSearch(this.query);
		});

		this.resultsEl = contentEl.createDiv({ cls: "cinevault-search-results" });
		this.renderResults();

		input.addEventListener("keydown", (event) => {
			if (event.key === "ArrowDown") {
				event.preventDefault();
				this.moveSelection(1);
			} else if (event.key === "ArrowUp") {
				event.preventDefault();
				this.moveSelection(-1);
			} else if (event.key === "Enter") {
				event.preventDefault();
				this.selectHighlightedResult();
			}
		});

		// Defer focus one tick so the modal's own open animation doesn't steal it.
		window.setTimeout(() => input.focus(), 0);
	}

	private renderResults(): void {
		const container = this.resultsEl;
		if (!container) return;
		container.empty();

		if (this.searching) {
			container.createEl("p", { text: "Searching…", cls: "cinevault-hint" });
			return;
		}
		if (this.searchError) {
			container.createEl("p", { text: this.searchError, cls: "cinevault-error" });
			return;
		}
		if (this.imdbHint) {
			container.createEl("p", { text: this.imdbHint, cls: "cinevault-hint" });
		}
		if (!this.query.trim()) {
			container.createEl("p", { text: "Start typing to search TMDB.", cls: "cinevault-hint" });
			return;
		}
		if (this.results.length === 0) {
			container.createEl("p", { text: "No results found.", cls: "cinevault-hint" });
			return;
		}

		for (const [index, result] of this.results.entries()) {
			const alreadyAdded = this.repository.isInLibrary(result.mediaType, result.tmdbId);
			const row = container.createDiv({ cls: "cinevault-result-row" });
			if (alreadyAdded) row.addClass("is-added");
			if (index === this.selectedResultIndex) row.addClass("is-selected");

			const posterEl = row.createDiv({ cls: "cinevault-result-poster" });
			const posterUrl = TmdbClient.imageUrl(result.posterPath, "w92");
			if (posterUrl) {
				const img = posterEl.createEl("img");
				img.src = posterUrl;
				img.loading = "lazy";
				img.alt = result.title;
			} else {
				posterEl.createDiv({ cls: "cinevault-poster-placeholder", text: "🎬" });
			}

			const infoEl = row.createDiv({ cls: "cinevault-result-info" });
			infoEl.createDiv({ text: result.title, cls: "cinevault-result-title" });
			const meta = [result.year ? String(result.year) : null, result.mediaType === "movie" ? "Movie" : "TV"]
				.filter((part): part is string => Boolean(part))
				.join(" · ");
			infoEl.createDiv({ text: meta, cls: "cinevault-result-meta" });
			if (alreadyAdded) {
				infoEl.createDiv({ text: "Already in your library", cls: "cinevault-result-added-badge" });
			}

			row.addEventListener("click", () => {
				this.selectedResultIndex = index;
				this.selectResult(result);
			});
		}
	}

	private async runSearch(query: string): Promise<void> {
		const requestSequence = ++this.searchRequestSequence;
		const imdbId = parseImdbId(query);
		if (imdbId) {
			this.tmdbService.cancelPendingSearch();
			this.searching = true;
			this.searchError = null;
			this.imdbHint = `Matched IMDb ID ${imdbId}`;
			this.results = [];
			this.selectedResultIndex = 0;
			this.renderResults();
			try {
				const result = await this.tmdbService.findByImdbId(imdbId);
				if (requestSequence !== this.searchRequestSequence) return;
				this.results = result ? [result] : [];
				this.searchError = result ? null : `No TMDB entry found for ${imdbId}.`;
			} catch (err) {
				if (requestSequence !== this.searchRequestSequence) return;
				this.searchError = friendlyTmdbErrorMessage(err);
			} finally {
				if (requestSequence === this.searchRequestSequence) {
					this.searching = false;
					this.selectedResultIndex = 0;
					this.renderResults();
				}
			}
			return;
		}

		this.imdbHint = null;
		if (!query.trim()) {
			this.searchRequestSequence++;
			this.results = [];
			this.searching = false;
			this.searchError = null;
			this.selectedResultIndex = 0;
			this.renderResults();
			return;
		}

		this.searching = true;
		this.searchError = null;
		this.selectedResultIndex = 0;
		this.renderResults();

		// TmdbService.search debounces internally and never settles a call
		// superseded by a newer one, so there's no stale-response race to
		// guard against here.
		try {
			const results = await this.tmdbService.search(query);
			if (requestSequence !== this.searchRequestSequence) return;
			this.results = results;
			this.searching = false;
			this.selectedResultIndex = 0;
			this.renderResults();
		} catch (err) {
			if (requestSequence !== this.searchRequestSequence) return;
			this.searching = false;
			this.searchError = friendlyTmdbErrorMessage(err);
			this.selectedResultIndex = 0;
			this.renderResults();
		}
	}

	// ==== confirm screen =====================================================

	/** Opens straight on a title's confirm screen (Back still leads to search). */
	openAt(title: Pick<TMDBSearchResult, "tmdbId" | "mediaType">): void {
		this.open();
		void this.selectResult(title);
	}

	private async selectResult(result: Pick<TMDBSearchResult, "tmdbId" | "mediaType">): Promise<void> {
		const existingEntry = this.repository.getByMedia(result.mediaType, result.tmdbId);
		if (existingEntry) {
			this.close();
			this.onOpenDetail(existingEntry.id);
			return;
		}

		this.details = null;
		this.loadingDetails = true;
		this.screen = "confirm";
		this.render();

		try {
			this.details = await this.tmdbService.getDetails(result.tmdbId, result.mediaType);
		} catch (err) {
			new Notice(friendlyTmdbErrorMessage(err));
			this.screen = "search";
		} finally {
			this.loadingDetails = false;
			this.render();
		}
	}

	private renderConfirmScreen(): void {
		const { contentEl } = this;

		this.renderBackLink(() => {
			this.screen = "search";
			this.details = null;
		});

		if (this.loadingDetails || !this.details) {
			contentEl.createEl("p", { text: "Loading details…", cls: "cinevault-hint" });
			return;
		}

		const details = this.details;
		const header = contentEl.createDiv({ cls: "cinevault-confirm-header" });

		const posterEl = header.createDiv({ cls: "cinevault-confirm-poster" });
		const posterUrl = TmdbClient.imageUrl(details.posterPath, "w185");
		if (posterUrl) {
			const img = posterEl.createEl("img");
			img.src = posterUrl;
			img.alt = details.title;
		} else {
			posterEl.createDiv({ cls: "cinevault-poster-placeholder", text: "🎬" });
		}

		const infoEl = header.createDiv({ cls: "cinevault-confirm-info" });
		infoEl.createEl("h3", { text: details.title });
		const yearAndType = [
			details.year ? String(details.year) : null,
			details.mediaType === "movie" ? "Movie" : "TV Show",
		]
			.filter((part): part is string => Boolean(part))
			.join(" · ");
		infoEl.createDiv({ text: yearAndType, cls: "cinevault-result-meta" });

		const creditLine = details.mediaType === "movie" ? details.director : details.creators.join(", ");
		if (creditLine) infoEl.createDiv({ text: creditLine, cls: "cinevault-confirm-credit" });
		if (details.genres.length > 0) {
			infoEl.createDiv({ text: details.genres.join(" · "), cls: "cinevault-confirm-genres" });
		}

		if (details.overview) {
			contentEl.createEl("p", { text: details.overview, cls: "cinevault-confirm-overview" });
		}

		if (this.repository.isInLibrary(details.mediaType, details.tmdbId)) {
			contentEl.createEl("p", { text: "This is already in your library.", cls: "cinevault-hint" });
			return;
		}

		const actions = contentEl.createDiv({ cls: "cinevault-confirm-actions" });

		const watchlistBtn = actions.createEl("button", { text: "Add to Watchlist" });
		watchlistBtn.addEventListener("click", () => this.confirmAddToWatchlist());

		const watchedBtn = actions.createEl("button", { text: "Mark as Watched", cls: "mod-cta" });
		watchedBtn.addEventListener("click", () => {
			this.screen = "rate";
			this.render();
		});
	}

	private async confirmAddToWatchlist(): Promise<void> {
		if (!this.details) return;
		try {
			const entry = await this.repository.addToWatchlist(this.details);
			new Notice(`Added "${entry.title}" to your watchlist.`);
			this.close();
		} catch (err) {
			new Notice(err instanceof DuplicateEntryError ? err.message : friendlyTmdbErrorMessage(err));
		}
	}

	// ==== rate screen ========================================================

	private renderRateScreen(): void {
		const { contentEl } = this;
		if (!this.details) {
			this.screen = "search";
			this.render();
			return;
		}
		const details = this.details;

		this.renderBackLink(() => {
			// Capture whatever's been typed so it's still there if the user
			// comes back to this screen later in the same session.
			if (this.watchFields) this.pendingWatchValues = this.watchFields.getValues();
			this.screen = "confirm";
		});

		const header = contentEl.createDiv({ cls: "cinevault-rate-header" });
		const thumb = header.createDiv({ cls: "cinevault-result-poster" });
		const thumbUrl = TmdbClient.imageUrl(details.posterPath, "w92");
		if (thumbUrl) thumb.createEl("img", { attr: { src: thumbUrl, alt: "" } });
		else thumb.createDiv({ cls: "cinevault-poster-placeholder", text: "🎬" });
		const titles = header.createDiv();
		titles.createEl("h3", { text: details.title });
		titles.createDiv({ text: "Mark as watched", cls: "cinevault-result-meta" });

		this.watchFields = renderWatchDetailsFields(contentEl, this.pendingWatchValues, this.getMaxRating());

		const actions = contentEl.createDiv({ cls: "cinevault-confirm-actions" });
		const saveBtn = actions.createEl("button", { text: "Save", cls: "mod-cta" });
		saveBtn.addEventListener("click", () => this.confirmAddAsWatched());
	}

	private async confirmAddAsWatched(): Promise<void> {
		if (!this.details || !this.watchFields) return;
		const values = this.watchFields.getValues();
		try {
			const entry = await this.repository.addAsWatched(this.details, {
				rating: values.rating,
				review: values.review.trim() || null,
				watchedDate: values.watchedDate || todayIso(),
			});
			new Notice(`Added "${entry.title}" as watched.`);
			this.close();
		} catch (err) {
			new Notice(err instanceof DuplicateEntryError ? err.message : friendlyTmdbErrorMessage(err));
		}
	}

	// ==== shared =============================================================

	private renderBackLink(onBack: () => void): void {
		const header = this.titleEl.parentElement ?? this.modalEl;
		const backBtn = header.createDiv({ cls: "modal-header-button mod-start clickable-icon cinevault-back", attr: { role: "button", "aria-label": "Back", tabindex: "0" } });
		setIcon(backBtn, "chevron-left");
		this.backBtn = backBtn;
		const go = () => {
			onBack();
			this.render();
		};
		backBtn.addEventListener("click", go);
		backBtn.addEventListener("keydown", (evt) => {
			if (evt.key === "Enter" || evt.key === " ") {
				evt.preventDefault();
				go();
			}
		});
	}
}