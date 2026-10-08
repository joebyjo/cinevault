import type { TMDBDetails } from "../api/tmdb-types";
import { IndexCache } from "./index-cache";
import { isValidRating, MediaEntry, MediaType, WatchStatus } from "./models";
import { MediaEntryDraft, VaultStore } from "./vault-store";
import type { MetadataPatch } from "./metadata";
import type { TFile } from "obsidian";

export class DuplicateEntryError extends Error {
	constructor(title: string) {
		super(`"${title}" is already in your library.`);
		this.name = "DuplicateEntryError";
	}
}

export class EntryNotFoundError extends Error {
	constructor(id: string) {
		super(`No library entry with id "${id}".`);
		this.name = "EntryNotFoundError";
	}
}

export class MissingNoteError extends Error {
	constructor(title: string, filePath: string) {
		super(`The note for "${title}" seems to have been moved or deleted (expected at "${filePath}").`);
		this.name = "MissingNoteError";
	}
}

function todayIso(): string {
	return new Date().toISOString().slice(0, 10);
}

/**
 * The single façade the UI is allowed to call for anything involving the
 * library. Coordinates VaultStore (file I/O) and IndexCache (dedupe/lookup)
 * and keeps an in-memory copy of every entry so LibraryView doesn't need
 * to re-read the vault on every render — it just calls getAll() and
 * subscribes via onChange() to know when to refresh.
 */
export class LibraryRepository {
	private readonly entriesById = new Map<string, MediaEntry>();
	private readonly changeListeners = new Set<() => void>();

	constructor(
		private readonly vaultStore: VaultStore,
		private readonly indexCache: IndexCache,
		private readonly getMaxRating: () => number
	) {}

	/**
	 * Registers a callback to run after any mutation (load, add, edit,
	 * delete). Returns an unsubscribe function. Used by LibraryView to
	 * refresh itself when data changes elsewhere (e.g. the Add modal).
	 */
	onChange(listener: () => void): () => void {
		this.changeListeners.add(listener);
		return () => this.changeListeners.delete(listener);
	}

	private notifyChange(): void {
		for (const listener of this.changeListeners) listener();
	}

	// ---- loading / reading --------------------------------------------------

	/** Full scan of the vault's library folder. Call once at plugin startup. */
	async loadAll(): Promise<{ entries: MediaEntry[]; skippedCount: number }> {
		const { entries, skipped } = await this.vaultStore.readAllEntries();

		this.entriesById.clear();
		for (const entry of entries) {
			this.entriesById.set(entry.id, entry);
		}
		this.indexCache.rebuildFrom(entries);

		this.notifyChange();
		return { entries, skippedCount: skipped };
	}

	getAll(): MediaEntry[] {
		return Array.from(this.entriesById.values());
	}

	getById(id: string): MediaEntry | null {
		return this.entriesById.get(id) ?? null;
	}

	getByMedia(mediaType: MediaType, tmdbId: number): MediaEntry | null {
		return this.getAll().find((entry) => entry.mediaType === mediaType && entry.tmdbId === tmdbId) ?? null;
	}

	isInLibrary(mediaType: MediaType, tmdbId: number): boolean {
		return this.indexCache.has(mediaType, tmdbId);
	}

	// ---- adding ---------------------------------------------------------------

	async addToWatchlist(
		details: TMDBDetails,
		opts: { review?: string | null } = {}
	): Promise<MediaEntry> {
		return this.createEntry(details, {
			status: "watchlist",
			rating: null,
			review: opts.review ?? null,
			watchedDate: null,
			watchCount: 0,
		});
	}

	async addAsWatched(
		details: TMDBDetails,
		opts: { rating?: number | null; review?: string | null; watchedDate?: string } = {}
	): Promise<MediaEntry> {
		return this.createEntry(details, {
			status: "watched",
			rating: opts.rating ?? null,
			review: opts.review ?? null,
			watchedDate: opts.watchedDate ?? todayIso(),
			watchCount: 1,
		});
	}

	private async createEntry(
		details: TMDBDetails,
		init: {
			status: WatchStatus;
			rating: number | null;
			review: string | null;
			watchedDate: string | null;
			watchCount: number;
		}
	): Promise<MediaEntry> {
		if (this.indexCache.has(details.mediaType, details.tmdbId)) {
			throw new DuplicateEntryError(details.title);
		}

		const maxRating = this.getMaxRating();
		const validRating = init.rating !== null && isValidRating(init.rating, maxRating) ? init.rating : null;

		const draft: MediaEntryDraft = {
			id: `${details.mediaType}-${details.tmdbId}`,
			tmdbId: details.tmdbId,
			mediaType: details.mediaType,
			title: details.title,
			year: details.year,
			status: init.status,
			rating: validRating,
			ratingScale: validRating !== null ? maxRating : null,
			watchedDate: init.watchedDate,
			watchCount: init.watchCount,
			dateAdded: new Date().toISOString(),
			review: init.review,
			posterPath: details.posterPath,
			backdropPath: details.backdropPath,
			genres: details.genres,
			overview: details.overview,
			runtime: details.mediaType === "movie" ? details.runtime : null,
			numberOfSeasons: details.mediaType === "tv" ? details.numberOfSeasons ?? undefined : undefined,
			numberOfEpisodes: details.mediaType === "tv" ? details.numberOfEpisodes ?? undefined : undefined,
			director: details.mediaType === "movie" ? details.director ?? undefined : undefined,
			creators: details.mediaType === "tv" ? details.creators : undefined,
			cast: details.cast,
			originalLanguage: details.originalLanguage,
			trailerKey: details.trailerKey,
			similar: details.similar,
		};

		const entry = await this.vaultStore.createNote(draft);
		this.entriesById.set(entry.id, entry);
		this.indexCache.set(entry.mediaType, entry.tmdbId, entry.filePath);
		this.notifyChange();
		return entry;
	}

	// ---- editing ----------------------------------------------------------

	async setStatus(id: string, status: WatchStatus): Promise<MediaEntry> {
		const entry = this.requireEntry(id);
		const file = this.requireFile(id);
		await this.vaultStore.updateFrontmatter(file, (fm) => {
			fm.status = status;
		});
		return this.applyAndStore({ ...entry, status });
	}

	/**
	 * Transitions an entry (typically from the watchlist) into "watched"
	 * with a rating/review/date, ensuring watch_count becomes at least 1.
	 * Distinct from updateWatchedDetails (which assumes the entry is
	 * already watched and doesn't touch status/watch_count) and addRewatch
	 * (which always increments the count and appends a Watch Log line —
	 * not appropriate for a first watch).
	 */
	async markAsWatched(
		id: string,
		values: { rating: number | null; review: string; watchedDate: string }
	): Promise<MediaEntry> {
		const entry = this.requireEntry(id);
		const file = this.requireFile(id);
		const maxRating = this.getMaxRating();
		const rating = values.rating !== null && isValidRating(values.rating, maxRating) ? values.rating : null;
		const ratingScale = rating !== null ? maxRating : null;
		const watchCount = entry.watchCount > 0 ? entry.watchCount : 1;

		await this.vaultStore.updateFrontmatter(file, (fm) => {
			fm.status = "watched";
			fm.watched_date = values.watchedDate;
			fm.watch_count = watchCount;
			fm.rating = rating;
			fm.rating_scale = ratingScale;
		});
		await this.vaultStore.updateReview(file, values.review);

		return this.applyAndStore({
			...entry,
			status: "watched",
			watchedDate: values.watchedDate,
			watchCount,
			rating,
			ratingScale,
			review: values.review || null,
		});
	}

	async updateWatchedDetails(
		id: string,
		updates: { rating?: number | null; review?: string | null; watchedDate?: string | null }
	): Promise<MediaEntry> {
		const entry = this.requireEntry(id);
		const file = this.requireFile(id);
		const maxRating = this.getMaxRating();
		const nextRating =
			updates.rating === undefined
				? entry.rating
				: updates.rating !== null && isValidRating(updates.rating, maxRating)
				? updates.rating
				: null;
		// Only re-stamped when the rating actually changes — leaving an
		// untouched rating's original scale alone, per the "never silently
		// rescale" rule.
		const nextRatingScale = updates.rating === undefined ? entry.ratingScale : nextRating !== null ? maxRating : null;

		if (updates.rating !== undefined || updates.watchedDate !== undefined) {
			await this.vaultStore.updateFrontmatter(file, (fm) => {
				if (updates.rating !== undefined) {
					fm.rating = nextRating;
					fm.rating_scale = nextRatingScale;
				}
				if (updates.watchedDate !== undefined) fm.watched_date = updates.watchedDate;
			});
		}

		if (updates.review !== undefined) {
			await this.vaultStore.updateReview(file, updates.review ?? "");
		}

		return this.applyAndStore({
			...entry,
			rating: nextRating,
			ratingScale: nextRatingScale,
			watchedDate: updates.watchedDate !== undefined ? updates.watchedDate : entry.watchedDate,
			review: updates.review !== undefined ? updates.review || null : entry.review,
		});
	}

	async applyMetadataPatch(id: string, patch: MetadataPatch): Promise<MediaEntry> {
		const entry = this.requireEntry(id);
		const file = this.requireFile(id);
		await this.vaultStore.updateMetadataFields(file, patch);
		const next: MediaEntry = { ...entry };
		const map: Record<string, keyof MediaEntry> = {
			title: "title", year: "year", poster_path: "posterPath", backdrop_path: "backdropPath",
			genres: "genres", overview: "overview", runtime: "runtime", number_of_seasons: "numberOfSeasons",
			number_of_episodes: "numberOfEpisodes", director: "director", creators: "creators", cast: "cast",
			trailer_key: "trailerKey", similar: "similar",
		};
		for (const [key, value] of Object.entries(patch)) {
			const target = map[key];
			if (target === "cast" && Array.isArray(value)) {
				next.cast = value.flatMap((item) => item && typeof item === "object" && typeof (item as Record<string, unknown>).tmdb_person_id === "number" && typeof (item as Record<string, unknown>).name === "string"
					? [{
						tmdbPersonId: (item as Record<string, unknown>).tmdb_person_id as number,
						name: (item as Record<string, unknown>).name as string,
						character: String((item as Record<string, unknown>).character ?? ""),
						profilePath: typeof (item as Record<string, unknown>).profile_path === "string" ? (item as Record<string, unknown>).profile_path as string : null,
					}]
					: []);
			} else if (target === "similar" && Array.isArray(value)) {
				next.similar = value.flatMap((item) => item && typeof item === "object" && ((item as Record<string, unknown>).media_type === "movie" || (item as Record<string, unknown>).media_type === "tv")
					? [{
						tmdbId: (item as Record<string, unknown>).tmdb_id as number,
						mediaType: (item as Record<string, unknown>).media_type as "movie" | "tv",
						title: String((item as Record<string, unknown>).title ?? ""),
						year: ((item as Record<string, unknown>).year as number | null) ?? null,
						posterPath: typeof (item as Record<string, unknown>).poster_path === "string" ? (item as Record<string, unknown>).poster_path as string : null,
					}]
					: []);
			} else if (target) (next[target] as unknown) = value;
		}
		if ("original_language" in patch || "original_language_name" in patch) {
			next.originalLanguage = {
				iso: String(patch.original_language ?? entry.originalLanguage?.iso ?? ""),
				displayName: String(patch.original_language_name ?? entry.originalLanguage?.displayName ?? ""),
			};
		}
		return this.applyAndStore(next);
	}

	async addRewatch(
		id: string,
		opts: { date?: string; rating?: number | null; note?: string } = {}
	): Promise<MediaEntry> {
		const entry = this.requireEntry(id);
		const file = this.requireFile(id);
		const maxRating = this.getMaxRating();

		const date = opts.date ?? todayIso();
		let rating = entry.rating;
		let ratingScale = entry.ratingScale;
		if (opts.rating !== undefined && opts.rating !== null && isValidRating(opts.rating, maxRating)) {
			rating = opts.rating;
			ratingScale = maxRating;
		}
		const nextWatchCount = entry.watchCount + 1;

		await this.vaultStore.updateFrontmatter(file, (fm) => {
			fm.status = "watched";
			fm.watched_date = date;
			fm.watch_count = nextWatchCount;
			fm.rating = rating;
			fm.rating_scale = ratingScale;
		});

		const stars = rating !== null ? ` — ★${rating.toFixed(1)}/${ratingScale}` : "";
		const note = opts.note ? ` — ${opts.note}` : "";
		await this.vaultStore.appendWatchLogLine(file, `- ${date}${stars}${note}`);

		return this.applyAndStore({
			...entry,
			status: "watched",
			watchedDate: date,
			watchCount: nextWatchCount,
			rating,
			ratingScale,
		});
	}

	// ---- deleting ---------------------------------------------------------

	async deleteEntry(id: string): Promise<void> {
		const entry = this.requireEntry(id);
		const file = this.vaultStore.getFileByPath(entry.filePath);
		if (file) {
			await this.vaultStore.deleteNote(file);
		}
		this.entriesById.delete(id);
		this.indexCache.delete(entry.mediaType, entry.tmdbId);
		this.notifyChange();
	}

	// ---- internals ----------------------------------------------------------

	private requireEntry(id: string): MediaEntry {
		const entry = this.entriesById.get(id);
		if (!entry) throw new EntryNotFoundError(id);
		return entry;
	}

	private requireFile(id: string): TFile {
		const entry = this.requireEntry(id);
		const file = this.vaultStore.getFileByPath(entry.filePath);
		if (!file) throw new MissingNoteError(entry.title, entry.filePath);
		return file;
	}

	/**
	 * Stores an already-computed entry (we know what we just wrote, so there's
	 * no need to re-read it from the vault — see the comment on
	 * VaultStore.createNote for why re-reading immediately after a write is
	 * unreliable) and returns it for convenience.
	 */
	private applyAndStore(entry: MediaEntry): MediaEntry {
		this.entriesById.set(entry.id, entry);
		this.notifyChange();
		return entry;
	}
}
