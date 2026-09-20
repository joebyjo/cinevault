import { App, Modal, Notice, Setting } from "obsidian";
import { TmdbClient } from "../api/tmdb-client";
import { friendlyTmdbErrorMessage, TmdbService } from "../api/tmdb-service";
import type { TMDBDetails, TMDBSearchResult } from "../api/tmdb-types";
import { DuplicateEntryError, LibraryRepository } from "../data/library-repository";
import { createRatingInput, RatingInputController } from "./rating-input";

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

	// confirm/rate screen state
	private details: TMDBDetails | null = null;
	private loadingDetails = false;

	private pendingRating: number | null = null;
	private pendingReview = "";
	private pendingDate: string = todayIso();
	private ratingController: RatingInputController | null = null;

	constructor(
		app: App,
		private readonly tmdbService: TmdbService,
		private readonly repository: LibraryRepository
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
		this.resultsEl = null;
		this.ratingController = null;

		if (this.screen === "search") this.renderSearchScreen();
		else if (this.screen === "confirm") this.renderConfirmScreen();
		else this.renderRateScreen();
	}

	// ==== search screen =====================================================

	private renderSearchScreen(): void {
		const { contentEl } = this;
		contentEl.createEl("h2", { text: "Add a movie or TV show" });

		const input = contentEl.createEl("input", { cls: "cinevault-search-input" });
		input.type = "text";
		input.placeholder = "Search movies and TV shows…";
		input.value = this.query;

		input.addEventListener("input", () => {
			this.query = input.value;
			this.runSearch(this.query);
		});

		this.resultsEl = contentEl.createDiv({ cls: "cinevault-search-results" });
		this.renderResults();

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
		if (!this.query.trim()) {
			container.createEl("p", { text: "Start typing to search TMDB.", cls: "cinevault-hint" });
			return;
		}
		if (this.results.length === 0) {
			container.createEl("p", { text: "No results found.", cls: "cinevault-hint" });
			return;
		}

		for (const result of this.results) {
			const alreadyAdded = this.repository.isInLibrary(result.mediaType, result.tmdbId);
			const row = container.createDiv({ cls: "cinevault-result-row" });
			if (alreadyAdded) row.addClass("is-added");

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

			row.addEventListener("click", () => this.selectResult(result));
		}
	}

	private async runSearch(query: string): Promise<void> {
		if (!query.trim()) {
			this.results = [];
			this.searching = false;
			this.searchError = null;
			this.renderResults();
			return;
		}

		this.searching = true;
		this.searchError = null;
		this.renderResults();

		// TmdbService.search debounces internally and never settles a call
		// superseded by a newer one, so there's no stale-response race to
		// guard against here.
		try {
			this.results = await this.tmdbService.search(query);
			this.searching = false;
			this.renderResults();
		} catch (err) {
			this.searching = false;
			this.searchError = friendlyTmdbErrorMessage(err);
			this.renderResults();
		}
	}

	// ==== confirm screen =====================================================

	private async selectResult(result: TMDBSearchResult): Promise<void> {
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
			this.screen = "confirm";
		});

		contentEl.createEl("h3", { text: `Mark "${details.title}" as watched` });

		const ratingRow = contentEl.createDiv({ cls: "cinevault-rating-row" });
		ratingRow.createSpan({ text: "Rating", cls: "cinevault-field-label" });
		this.ratingController = createRatingInput(ratingRow, {
			initial: this.pendingRating,
			onChange: (value) => {
				this.pendingRating = value;
			},
		});

		new Setting(contentEl).setName("Watched on").addText((text) => {
			text.inputEl.type = "date";
			text.setValue(this.pendingDate);
			text.onChange((value) => {
				this.pendingDate = value;
			});
		});

		new Setting(contentEl)
			.setName("Review")
			.setDesc("Optional. Plain Markdown — you can keep writing in the note afterward.")
			.addTextArea((ta) => {
				ta.setPlaceholder("What did you think?");
				ta.setValue(this.pendingReview);
				ta.onChange((value) => {
					this.pendingReview = value;
				});
				ta.inputEl.rows = 5;
				ta.inputEl.addClass("cinevault-review-textarea");
			});

		const actions = contentEl.createDiv({ cls: "cinevault-confirm-actions" });
		const saveBtn = actions.createEl("button", { text: "Save", cls: "mod-cta" });
		saveBtn.addEventListener("click", () => this.confirmAddAsWatched());
	}

	private async confirmAddAsWatched(): Promise<void> {
		if (!this.details) return;
		try {
			const entry = await this.repository.addAsWatched(this.details, {
				rating: this.ratingController?.getValue() ?? this.pendingRating,
				review: this.pendingReview.trim() || null,
				watchedDate: this.pendingDate || todayIso(),
			});
			new Notice(`Added "${entry.title}" as watched.`);
			this.close();
		} catch (err) {
			new Notice(err instanceof DuplicateEntryError ? err.message : friendlyTmdbErrorMessage(err));
		}
	}

	// ==== shared =============================================================

	private renderBackLink(onBack: () => void): void {
		const backBtn = this.contentEl.createEl("button", { text: "← Back", cls: "cinevault-back-link" });
		backBtn.type = "button";
		backBtn.addEventListener("click", () => {
			onBack();
			this.render();
		});
	}
}
