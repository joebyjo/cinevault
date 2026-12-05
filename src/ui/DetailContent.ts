import { App, Component, MarkdownRenderer, Menu, Modal, Notice, Platform, setIcon, setTooltip } from "obsidian";
import { TmdbClient } from "../api/tmdb-client";
import type { LibraryRepository } from "../data/library-repository";
import type { EntryRefreshResult } from "../data/metadata-refresh-service";
import { METADATA_FIELDS } from "../data/metadata";
import { languageName } from "../data/language";
import { DEFAULT_MAX_RATING, MediaEntry } from "../data/models";
import { AddRewatchModal } from "./AddRewatchModal";
import { ConfirmModal } from "./ConfirmModal";
import { EditWatchDetailsModal } from "./EditWatchDetailsModal";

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
 * Renders one entry's full detail UI (backdrop, header, review, TMDB info,
 * actions) into a given container, and owns the actions themselves (Edit,
 * Mark as Unwatched/Watched, Add Rewatch, Delete).
 *
 * Deliberately host-agnostic: it doesn't know or care whether it's inside
 * a workspace leaf (DetailView) or a Modal (DetailModal) — both shells own
 * one of these and just tell it which entry to show and what to do after
 * a delete (detach a leaf vs. close a modal). This is the single place
 * detail-view behavior lives; DetailView and DetailModal contain no
 * rendering or action logic of their own.
 *
 * Owns a private Component (rather than relying on the host being one —
 * Modal implements CloseableComponent, not Component, so it can't be
 * passed to MarkdownRenderer.render directly) so the rendered review's
 * lifecycle is cleaned up correctly regardless of which shell is hosting
 * this content. Callers must call destroy() when they're done with it.
 */
export class DetailContent {
	private entryId: string | null = null;
	private readonly markdownComponent = new Component();
	private readonly unsubscribe: () => void;

	constructor(
		private readonly app: App,
		private readonly repository: LibraryRepository,
		private readonly container: HTMLElement,
		private readonly onAfterDelete: () => void,
		private readonly getMaxRating: () => number,
		private readonly refreshEntry: (id: string) => Promise<EntryRefreshResult>,
		private readonly onOpenNote: () => void = () => {}
	) {
		this.markdownComponent.load();
		this.unsubscribe = repository.onChange(() => this.render());
		this.render();
	}

	setEntryId(entryId: string | null): void {
		this.entryId = entryId;
		this.render();
	}

	getEntryId(): string | null {
		return this.entryId;
	}

	getCurrentEntry(): MediaEntry | null {
		return this.entryId ? this.repository.getById(this.entryId) : null;
	}

	/** Unsubscribes from repository changes and tears down the Markdown
	 * rendering lifecycle. Call this from the host's onClose. */
	destroy(): void {
		this.unsubscribe();
		this.markdownComponent.unload();
	}

	// ==== rendering ==========================================================

	private render(): void {
		const container = this.container;
		container.empty();
		container.addClass("cinevault-detail-view");

		const entry = this.getCurrentEntry();
		if (!entry) {
			container.createEl("p", {
				text: "This title couldn't be found, it may have been deleted.",
				cls: "cinevault-hint",
			});
			return;
		}

		const backdrop = this.renderBackdrop(container, entry);
		this.renderHeader(container, entry, Boolean(backdrop));
		const grid = container.createDiv({ cls: "cinevault-detail-grid" });
		this.renderMainColumn(grid, entry);
		this.renderSidebar(grid, entry);
	}

	private renderBackdrop(container: HTMLElement, entry: MediaEntry): HTMLElement | null {
		const backdropUrl = TmdbClient.imageUrl(entry.backdropPath, "w780");
		if (!backdropUrl) return null;
		const backdrop = container.createDiv({ cls: "cinevault-detail-backdrop" });
		backdrop.setCssProps({ "--cinevault-backdrop": `url("${backdropUrl}")` });
		if (entry.trailerKey) this.renderTrailerButton(backdrop, entry.trailerKey);
		return backdrop;
	}

	private renderHeader(container: HTMLElement, entry: MediaEntry, hasBackdrop: boolean): void {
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
		this.renderMeta(infoEl, entry);
		this.renderGenres(infoEl, entry);
		const creditLabel = entry.mediaType === "movie" ? "Directed by" : "Created by";
		const creditValue = entry.mediaType === "movie" ? entry.director : entry.creators?.join(", ");
		if (creditValue) infoEl.createDiv({ text: `${creditLabel} ${creditValue}`, cls: "cinevault-detail-credit" });
		this.renderStatus(infoEl, entry);
		if (!hasBackdrop && entry.trailerKey) this.renderTrailerButton(infoEl, entry.trailerKey, true);
		this.renderActions(infoEl, entry);
	}

	private renderMeta(container: HTMLElement, entry: MediaEntry): void {
		const extent =
			entry.mediaType === "movie"
				? entry.runtime
					? `${entry.runtime} min`
					: null
				: entry.numberOfSeasons
					? `${entry.numberOfSeasons} season${entry.numberOfSeasons === 1 ? "" : "s"}${
							entry.numberOfEpisodes ? ` · ${entry.numberOfEpisodes} episodes` : ""
					  }`
					: null;
		const meta = [entry.year ? String(entry.year) : null, entry.mediaType === "movie" ? "Movie" : "TV Show", extent, entry.originalLanguage && languageName(entry.originalLanguage.iso)].filter(
			(value): value is string => Boolean(value)
		);
		if (meta.length) container.createDiv({ text: meta.join(" · "), cls: "cinevault-detail-meta" });
	}

	private renderGenres(container: HTMLElement, entry: MediaEntry): void {
		if (!entry.genres.length) return;
		const genres = container.createDiv({ cls: "cinevault-detail-genres" });
		for (const genre of entry.genres) genres.createSpan({ text: genre, cls: "cinevault-detail-genre" });
	}

	private renderStatus(container: HTMLElement, entry: MediaEntry): void {
		const status = container.createDiv({ cls: "cinevault-detail-status" });
		if (entry.status === "watched") {
			if (entry.rating !== null) {
				status.createSpan({
					text: `★ ${entry.rating.toFixed(1)}/${entry.ratingScale ?? DEFAULT_MAX_RATING}`,
					cls: "cinevault-detail-rating",
				});
			}
			if (entry.watchedDate) {
				status.createSpan({ text: `Watched ${formatDisplayDate(entry.watchedDate)}` });
				if (entry.watchCount > 1) status.createSpan({ text: ` · ${entry.watchCount} times`, cls: "cinevault-detail-status-muted" });
			} else if (entry.rating === null) {
				status.createSpan({ text: "Watched", cls: "cinevault-detail-status-muted" });
			}
		} else {
			status.createSpan({ text: "On your watchlist", cls: "cinevault-detail-watchlist" });
		}
	}

	private renderTrailerButton(container: HTMLElement, key: string, compact = false): void {
		const trailer = container.createEl("button", {
			cls: compact ? "cinevault-trailer-button cinevault-trailer-button-compact" : "cinevault-trailer-button",
			attr: { "aria-label": "Watch trailer" },
		});
		setIcon(trailer, "play");
		setTooltip(trailer, "Watch trailer");
		trailer.addEventListener("click", () => this.openTrailer(key));
	}

	private renderMainColumn(container: HTMLElement, entry: MediaEntry): void {
		const main = container.createDiv({ cls: "cinevault-detail-main" });
		if (entry.overview) {
			const section = this.createSection(main, "Overview");
			section.createEl("p", { text: entry.overview, cls: "cinevault-detail-overview" });
		}
		if (entry.review?.trim()) {
			const section = this.createSection(main, "My Review");
			const reviewEl = section.createDiv({ cls: "cinevault-detail-review" });
			void MarkdownRenderer.render(this.app, entry.review, reviewEl, entry.filePath, this.markdownComponent);
		}
		if (entry.cast?.length) this.renderCast(main, entry);

		if (entry.similar?.length) this.renderSimilar(main, entry)
	}

	private renderCast(container: HTMLElement, entry: MediaEntry): void {
		const section = this.createSection(container, "Cast");
		const row = section.createDiv({ cls: "cinevault-cast-row" });
		for (const member of entry.cast ?? []) {
			const chip = row.createDiv({ cls: "cinevault-cast-chip", attr: { "data-tmdb-person-id": String(member.tmdbPersonId) } });
			const avatar = chip.createDiv({ cls: "cinevault-cast-avatar" });
			if (member.profilePath) {
				const imageUrl = TmdbClient.imageUrl(member.profilePath, "w92");
				if (imageUrl) avatar.createEl("img", { attr: { src: imageUrl, alt: member.name } });
			} else {
				avatar.setText(member.name.charAt(0).toUpperCase());
			}
			chip.createDiv({ cls: "cinevault-cast-name", text: member.name });
			chip.createDiv({ cls: "cinevault-cast-character", text: member.character });
		}
	}

	private renderSidebar(container: HTMLElement, entry: MediaEntry): void {
		const sidebar = container.createDiv({ cls: "cinevault-detail-sidebar" });
		// The hero owns all available facts, so avoid duplicating them here.
		sidebar.remove();
	}

	private createSection(container: HTMLElement, label: string): HTMLElement {
		const section = container.createDiv({ cls: "cinevault-detail-section" });
		section.createDiv({ text: label, cls: "cinevault-detail-section-label" });
		return section;
	}

	private openTrailer(key: string): void {
		const modal = new Modal(this.app);
		modal.onOpen = () => {
			modal.titleEl.setText("Trailer");
			modal.modalEl.addClass("cinevault-trailer-modal");
			const frame = modal.contentEl.createEl("iframe", {
				cls: "cinevault-trailer-frame",
				attr: { src: `https://www.youtube.com/embed/${encodeURIComponent(key)}?autoplay=1`, title: "Trailer", allowfullscreen: "true" },
			});
			frame.setAttribute("allow", "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture");
		};
		modal.onClose = () => modal.contentEl.empty();
		modal.open();
	}

	private renderSimilar(container: HTMLElement, entry: MediaEntry): void {
		if (!entry.similar?.length) return;
		const section = this.createSection(container, "You might also like");
		const row = section.createDiv({ cls: "cinevault-similar-row" });
		for (const title of entry.similar) {
			const card = row.createDiv({
				cls: "cinevault-similar-card",
				attr: { "data-tmdb-id": String(title.tmdbId), "data-media-type": title.mediaType },
			});
			const poster = card.createDiv({ cls: "cinevault-similar-poster" });
			const posterUrl = TmdbClient.imageUrl(title.posterPath, "w92");
			if (posterUrl) poster.createEl("img", { attr: { src: posterUrl, alt: title.title } });
			else poster.createDiv({ cls: "cinevault-poster-placeholder", text: "🎬" });
			card.createDiv({ cls: "cinevault-similar-title", text: title.title });
			card.createDiv({ cls: "cinevault-similar-year", text: title.year ? String(title.year) : "" });
		}
	}

	private renderActions(container: HTMLElement, entry: MediaEntry): void {
		const actions = container.createDiv({ cls: "cinevault-detail-actions" });

		if (entry.status === "watched") {
			this.createIconButton(actions, "pencil", "Edit", () => this.openEditModal(entry));
			this.createIconButton(actions, "rotate-ccw", "Add Rewatch", () => this.openRewatchModal(entry));
			this.createIconButton(actions, "eye-off", "Mark as Unwatched", () => void this.handleMoveToWatchlist(entry));
		} else {
			const watchedBtn = actions.createEl("button", { text: "Mark as Watched", cls: "mod-cta" });
			watchedBtn.addEventListener("click", () => this.openMarkAsWatchedModal(entry));
		}

		// Phones: secondary actions go in a ⋯ menu so the row fits on one line.
		if (Platform.isPhone) {
			const more = this.createIconButton(actions, "more-horizontal", "More actions", () => {
				const menu = new Menu();
				menu.addItem((i) => i.setTitle("Open note").setIcon("file-text").onClick(() => void this.openNote(entry)));
				menu.addItem((i) => i.setTitle("Refresh metadata").setIcon("refresh-cw").onClick(() => void this.handleRefresh(entry, more)));
				menu.addSeparator();
				menu.addItem((i) => i.setTitle("Delete").setIcon("trash-2").setWarning(true).onClick(() => this.confirmDelete(entry)));
				menu.showAtPosition({ x: more.getBoundingClientRect().left, y: more.getBoundingClientRect().bottom });
			}, "cinevault-detail-more cinevault-detail-refresh");
			return;
		}
		this.createIconButton(actions, "file-text", "Open note", () => void this.openNote(entry));
		const refreshBtn = this.createIconButton(actions, "refresh-cw", "Refresh metadata", () => void this.handleRefresh(entry, refreshBtn), "cinevault-detail-refresh");
		this.createIconButton(actions, "trash-2", "Delete", () => this.confirmDelete(entry), "cinevault-detail-delete");
	}

	private createIconButton(
		container: HTMLElement,
		icon: string,
		label: string,
		onClick: () => void,
		cls?: string
	): HTMLButtonElement {
		const button = container.createEl("button", { cls: `clickable-icon${cls ? ` ${cls}` : ""}`, attr: { "aria-label": label } });
		setIcon(button, icon);
		setTooltip(button, label);
		button.addEventListener("click", onClick);
		return button;
	}

	// ==== actions ============================================================

	private openEditModal(entry: MediaEntry): void {
		new EditWatchDetailsModal(
			this.app,
			"Edit your rating & review",
			{ rating: entry.rating, review: entry.review ?? "", watchedDate: entry.watchedDate ?? todayIso() },
			this.getMaxRating,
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
			this.getMaxRating,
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
			this.getMaxRating,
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

	private async openNote(entry: MediaEntry): Promise<void> {
		const file = this.app.vault.getFileByPath(entry.filePath);
		if (!file) { new Notice(`Couldn't find the note for "${entry.title}".`); return; }
		this.onOpenNote();
		// Phones show one view at a time, so open in place there; elsewhere keep the detail tab.
		await this.app.workspace.getLeaf(Platform.isPhone ? false : "tab").openFile(file);
	}

	private async handleRefresh(entry: MediaEntry, button: HTMLButtonElement): Promise<void> {
		button.disabled = true;
		button.addClass("is-loading");
		try {
			const result = await this.refreshEntry(entry.id);
			if (result.error || result.skipped) new Notice(`Couldn't refresh "${entry.title}": ${result.error ?? result.skipped}`);
			else if (result.notFound) new Notice(`"${entry.title}" wasn't found on TMDB.`);
			else if (!result.changed) new Notice(`"${entry.title}" is already up to date.`);
			else {
				const labels = result.changedFields.map((id) => METADATA_FIELDS.find((f) => f.id === id)?.label ?? id);
				new Notice(`Updated ${labels.join(", ")}.`);
			}
		} catch (err) {
			new Notice(err instanceof Error ? err.message : "Something went wrong.");
		} finally {
			// On success the repository change re-renders this view, replacing the button.
			button.disabled = false;
			button.removeClass("is-loading");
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
				this.onAfterDelete();
			}
		).open();
	}
}
