export type MediaType = "movie" | "tv";
export type WatchStatus = "watchlist" | "watched";

/**
 * A single watch event. Not fully used until proper rewatch history lands,
 * but the shape exists now so that feature doesn't require a data migration.
 */
export interface WatchEntry {
	date: string; // ISO date, e.g. "2026-09-18"
	rating?: number;
	note?: string;
}

/**
 * The in-memory representation of one library item, assembled by the
 * repository from a note's frontmatter + body. UI code should only ever
 * work with this type — never with raw frontmatter or TFile objects.
 */
export interface MediaEntry {
	id: string; // `${mediaType}-${tmdbId}`, stable identity
	tmdbId: number;
	mediaType: MediaType;
	title: string;
	year: number | null;

	status: WatchStatus;
	rating: number | null; // current/overall rating, see isValidRating()
	watchedDate: string | null; // most recent (or only) watch date, ISO date
	watchCount: number;
	dateAdded: string; // ISO datetime

	review: string | null; // Markdown, from the note body

	posterPath: string | null; // TMDB relative path, e.g. "/abc123.jpg"
	backdropPath: string | null;
	genres: string[];
	overview: string;
	runtime: number | null; // minutes, movies only

	numberOfSeasons?: number; // tv only
	numberOfEpisodes?: number; // tv only
	director?: string; // movies
	creators?: string[]; // tv

	filePath: string; // vault path to the backing note

	/** Reserved for future granular rewatch tracking. Not populated in MVP. */
	watchHistory?: WatchEntry[];
}

export const RATING_MIN = 0.5;
export const RATING_MAX = 5;
export const RATING_STEP = 0.5;

/** A valid rating is 0.5–5.0 in 0.5 increments. */
export function isValidRating(value: number): boolean {
	if (value < RATING_MIN || value > RATING_MAX) return false;
	const steps = value / RATING_STEP;
	return Math.abs(steps - Math.round(steps)) < 1e-9;
}
