import { ItemView, MarkdownRenderer, Notice, ViewStateResult, WorkspaceLeaf } from "obsidian";
import { TmdbClient } from "../api/tmdb-client";
import type { LibraryRepository } from "../data/library-repository";
import type { MediaEntry } from "../data/models";
import { AddRewatchModal } from "./AddRewatchModal";
import { ConfirmModal } from "./ConfirmModal";
import { EditWatchDetailsModal } from "./EditWatchDetailsModal";

export const VIEW_TYPE_DETAIL = "cinevault-detail-view";

function todayIso(): string {
	return new Date().toISOString().slice(0, 10);
}

/** Parsed as local calendar values, not `new Date(isoString)` — see the
 * same note in media-card.ts for why. */
function formatDisplayDate(isoDate: string): string {
	const [year, month, day] = isoDate.split("-").map(Number);
	if (!year || !month || !day) return isoDate;
	return new Date(year, month - 1, day).toLocaleDateString(undefined, {
		month: "short",
		day: "numeric",
		year: "numeric",
	});
}

/**
 * One tab per title (see ARCHITECTURE.md decision #3), identified by
 * MediaEntry id, passed through setState/getState the same way
 * LibraryView's active tab is.
 */
export class DetailView extends ItemView {
	private entryId: string | null = null;
	private unsubscribe: (() => void) | null = null;

	constructor(leaf: WorkspaceLeaf, private readonly repository: LibraryRepository) {
		super(leaf);
	}

	getViewType(): string {
		return VIEW_TYPE_DETAIL;
	}

	getDisplayText(): string {
		return this.currentEntry()?.title ?? "CineVault";
	}

	getIcon(): string {
		return "clapperboard";
	}

	getState(): Record<string, unknown> {
		return { entryId: this.entryId };
	}

	async setState(state: unknown, result: ViewStateResult): Promise<void> {
		await super.setState(state, result);
		const id = (state as { entryId?: unknown } | null)?.entryId;
		if (typeof id === "string") {
			this.entryId = id;
			this.render();
		}
	}

	async onOpen(): Promise<void> {
		this.unsubscribe = this.repository.onChange(() => this.render());
		this.render();
	}

	async onClose(): Promise<void> {
		this.unsubscribe?.();
		this.unsubscribe = null;
	}

	private currentEntry(): MediaEntry | null {
		return this.entryId ? this.repository.getById(this.entryId) : null;
	}

	// ==== rendering ==========================================================

	private render(): void {
		const container = this.contentEl;
		container.empty();
		container.addClass("cinevault-detail-view");

		const entry = this.currentEntry();
		if (!entry) {
			container.createEl("p", {
				text: "This title couldn't be found — it may have been deleted.",
				cls: "cinevault-hint",
			});
			return;
		}

		this.renderBackdrop(container, entry);
		this.renderHeader(container, entry);
		this.renderReview(container, entry);
		this.renderTmdbInfo(container, entry);
		this.renderActions(container, entry);
	}

	private renderBackdrop(container: HTMLElement, entry: MediaEntry): void {
		const backdropUrl = TmdbClient.imageUrl(entry.backdropPath, "w780");
		if (!backdropUrl) return;
		const backdrop = container.createDiv({ cls: "cinevault-detail-backdrop" });
		backdrop.style.backgroundImage = `url("${backdropUrl}")`;
	}

	private renderHeader(container: HTMLElement, entry: MediaEntry): void {
		const header = container.createDiv({ cls: "cinevault-detail-header" });

		const posterEl = header.createDiv({ cls: "cinevault-detail-poster" });
		const posterUrl = TmdbClient.imageUrl(entry.posterPath, "w342");
		if (posterUrl) {
			const img = posterEl.createEl("img");
			img.src = posterUrl;
			img.alt = entry.title;
		} else {
			posterEl.createDiv({ cls: "cinevault-poster-placeholder", text: "🎬" });
		}

		const infoEl = header.createDiv({ cls: "cinevault-detail-info" });
		infoEl.createEl("h1", { text: entry.title });

		const yearAndType = [entry.year ? String(entry.year) : null, entry.mediaType === "movie" ? "Movie" : "TV Show"]
			.filter((p): p is string => Boolean(p))
			.join(" · ");
		infoEl.createDiv({ text: yearAndType, cls: "cinevault-result-meta" });

		if (entry.status === "watched") {
			infoEl.createDiv({
				text: entry.rating !== null ? `★ ${entry.rating.toFixed(1)}` : "Not rated",
				cls: "cinevault-detail-rating",
			});
			if (entry.watchedDate) {
				const times = entry.watchCount > 1 ? ` · Watched ${entry.watchCount} times` : "";
				infoEl.createDiv({
					text: `Watched ${formatDisplayDate(entry.watchedDate)}${times}`,
					cls: "cinevault-result-meta",
				});
			}
		} else {
			infoEl.createDiv({ text: "On your watchlist", cls: "cinevault-result-meta" });
		}
	}

	private renderReview(container: HTMLElement, entry: MediaEntry): void {
		if (!entry.review || !entry.review.trim()) return;

		const section = container.createDiv({ cls: "cinevault-detail-section" });
		section.createEl("h3", { text: "My Review" });
		const reviewEl = section.createDiv({ cls: "cinevault-detail-review" });
		// `this` (the ItemView) is the owning Component, so the rendered
		// content's lifecycle (embedded links, etc.) is cleaned up
		// automatically when this view closes.
		void MarkdownRenderer.render(this.app, entry.review, reviewEl, entry.filePath, this);
	}

	private renderTmdbInfo(container: HTMLElement, entry: MediaEntry): void {
		const section = container.createDiv({ cls: "cinevault-detail-section" });
		section.createEl("h3", { text: "TMDB Information" });

		const creditLabel = entry.mediaType === "movie" ? "Director" : "Creators";
		const creditValue = entry.mediaType === "movie" ? entry.director : entry.creators?.join(", ");
		if (creditValue) {
			const row = section.createDiv({ cls: "cinevault-detail-fact" });
			row.createEl("strong", { text: `${creditLabel}: ` });
			row.createSpan({ text: creditValue });
		}

		if (entry.genres.length > 0) {
			const row = section.createDiv({ cls: "cinevault-detail-fact" });
			row.createEl("strong", { text: "Genres: " });
			row.createSpan({ text: entry.genres.join(", ") });
		}

		const extent =
			entry.mediaType === "movie"
				? entry.runtime
					? `${entry.runtime} min`
					: null
				: entry.numberOfSeasons
				? `${entry.numberOfSeasons} season${entry.numberOfSeasons === 1 ? "" : "s"}${
						entry.numberOfEpisodes ? `, ${entry.numberOfEpisodes} episodes` : ""
				  }`
				: null;
		if (extent) {
			const row = section.createDiv({ cls: "cinevault-detail-fact" });
			row.createEl("strong", { text: entry.mediaType === "movie" ? "Runtime: " : "Seasons: " });
			row.createSpan({ text: extent });
		}

		if (entry.overview) {
			const overviewEl = section.createDiv({ cls: "cinevault-detail-overview" });
			overviewEl.createEl("strong", { text: "Overview" });
			overviewEl.createEl("p", { text: entry.overview });
		}
	}

	private renderActions(container: HTMLElement, entry: MediaEntry): void {
		const actions = container.createDiv({ cls: "cinevault-detail-actions" });

		if (entry.status === "watched") {
			const editBtn = actions.createEl("button", { text: "Edit" });
			editBtn.addEventListener("click", () => this.openEditModal(entry));

			const unwatchBtn = actions.createEl("button", { text: "Mark as Unwatched" });
			unwatchBtn.addEventListener("click", () => this.handleMoveToWatchlist(entry));

			const rewatchBtn = actions.createEl("button", { text: "Add Rewatch" });
			rewatchBtn.addEventListener("click", () => this.openRewatchModal(entry));
		} else {
			const watchedBtn = actions.createEl("button", { text: "Mark as Watched", cls: "mod-cta" });
			watchedBtn.addEventListener("click", () => this.openMarkAsWatchedModal(entry));
		}

		const deleteBtn = actions.createEl("button", { text: "Delete", cls: "mod-warning" });
		deleteBtn.addEventListener("click", () => this.confirmDelete(entry));
	}

	// ==== actions ============================================================

	private openEditModal(entry: MediaEntry): void {
		new EditWatchDetailsModal(
			this.app,
			"Edit your rating & review",
			{ rating: entry.rating, review: entry.review ?? "", watchedDate: entry.watchedDate ?? todayIso() },
			async (values) => {
				await this.repository.updateWatchedDetails(entry.id, values);
				new Notice("Updated.");
			}
		).open();
	}

	private openMarkAsWatchedModal(entry: MediaEntry): void {
		new EditWatchDetailsModal(
			this.app,
			`Mark "${entry.title}" as watched`,
			{ rating: null, review: "", watchedDate: todayIso() },
			async (values) => {
				await this.repository.markAsWatched(entry.id, values);
				new Notice(`Marked "${entry.title}" as watched.`);
			}
		).open();
	}

	private openRewatchModal(entry: MediaEntry): void {
		new AddRewatchModal(
			this.app,
			`Add a rewatch of "${entry.title}"`,
			{ rating: entry.rating, date: todayIso() },
			async (values) => {
				await this.repository.addRewatch(entry.id, values);
				new Notice("Rewatch added.");
			}
		).open();
	}

	private async handleMoveToWatchlist(entry: MediaEntry): Promise<void> {
		try {
			await this.repository.setStatus(entry.id, "watchlist");
			new Notice(`Moved "${entry.title}" back to your watchlist.`);
		} catch (err) {
			new Notice(err instanceof Error ? err.message : "Something went wrong.");
		}
	}

	private confirmDelete(entry: MediaEntry): void {
		new ConfirmModal(
			this.app,
			"Delete this entry?",
			`This deletes "${entry.title}" from your library. The note is sent to your vault's trash, per your Obsidian settings.`,
			"Delete",
			async () => {
				await this.repository.deleteEntry(entry.id);
				new Notice(`Deleted "${entry.title}".`);
				this.leaf.detach();
			}
		).open();
	}
}