export type MediaType = "movie" | "tv";
export type WatchStatus = "watchlist" | "watched";
import type { TMDBCastMember, TMDBLanguage, TMDBSimilarTitle } from "../api/tmdb-types";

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
	/**
	 * The maximum-rating setting in effect when `rating` was recorded
	 * (e.g. 5, 10). Null exactly when rating is null. Never changed except
	 * when the rating itself is re-recorded — see ARCHITECTURE.md's note
	 * on preserving original rating scale.
	 */
	ratingScale: number | null;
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
	cast?: TMDBCastMember[];
	originalLanguage?: TMDBLanguage | null;
	trailerKey?: string | null;
	similar?: TMDBSimilarTitle[];

	filePath: string; // vault path to the backing note

	/** Reserved for future granular rewatch tracking. Not populated in MVP. */
	watchHistory?: WatchEntry[];
	/** Frontmatter keys not owned by CineVault, retained during migrations. */
	extraFrontmatter?: Record<string, unknown>;
}

export interface LibraryMigrationReport {
	total: number;
	updated: number;
	unchanged: number;
	skipped: number;
	failed: string[];
}

export const RATING_MIN = 0.5;
export const RATING_STEP = 0.5;
export const DEFAULT_MAX_RATING = 5;
export const MIN_MAX_RATING = 1;
export const MAX_MAX_RATING = 10;

/** A valid rating is 0.5–max in 0.5 increments. `max` defaults to
 * DEFAULT_MAX_RATING for convenience, but callers validating a rating
 * against the *currently configured* maximum, or against a specific
 * entry's own recorded rating_scale, should always pass it explicitly. */
export function isValidRating(value: number, max: number = DEFAULT_MAX_RATING): boolean {
	if (value < RATING_MIN || value > max) return false;
	const steps = value / RATING_STEP;
	return Math.abs(steps - Math.round(steps)) < 1e-9;
}

/** Validates a candidate value for the "maximum rating" *setting* itself
 * (not a rating) — must be a sane, star-widget-friendly, 0.5-aligned value. */
export function isValidMaxRating(value: number): boolean {
	if (!Number.isFinite(value)) return false;
	if (value < MIN_MAX_RATING || value > MAX_MAX_RATING) return false;
	const steps = value / RATING_STEP;
	return Math.abs(steps - Math.round(steps)) < 1e-9;
}