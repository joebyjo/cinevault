import type { TMDBSimilarTitle } from "../api/tmdb-types";
import type { MediaEntry } from "./models";
import { watchDates } from "./watch-history";

/** A stable pick from `length` items for a given seed (FNV-1a hash), so a choice holds until the seed changes. */
export function seededIndex(seed: string, length: number): number {
	let hash = 0x811c9dc5;
	for (let i = 0; i < seed.length; i++) {
		hash ^= seed.charCodeAt(i);
		hash = Math.imul(hash, 0x01000193);
	}
	return (hash >>> 0) % length;
}

/** Tonight's pick: a watchlist title that stays the same for a seed (the date plus Shuffle presses). */
export function pickTonight(entries: MediaEntry[], seed: string, opts: { under2h: boolean }): MediaEntry | null {
	const pool = entries
		.filter((e) => e.status === "watchlist")
		.filter((e) => !opts.under2h || (e.mediaType === "movie" && e.runtime !== null && e.runtime <= 120))
		.sort((a, b) => a.id.localeCompare(b.id)); // stable order, so the same seed gives the same pick
	return pool.length ? pool[seededIndex(seed, pool.length)] : null;
}

export interface BecauseYouWatched {
	source: MediaEntry;
	titles: TMDBSimilarTitle[];
}

/**
 * Titles you've watched that have recommendations you don't own yet, best
 * first: rated 80%+ of the scale, then the rest, each most recently watched first.
 */
export function becauseYouWatchedSources(entries: MediaEntry[]): BecauseYouWatched[] {
	const owned = new Set(entries.map((e) => e.id));
	const lastWatched = (e: MediaEntry) => watchDates(e).pop() ?? "";
	const loved = (e: MediaEntry) => e.rating !== null && !!e.ratingScale && e.rating / e.ratingScale >= 0.8;
	return entries
		.filter((e) => e.status === "watched")
		.map((source) => ({ source, titles: (source.similar ?? []).filter((t) => !owned.has(`${t.mediaType}-${t.tmdbId}`)) }))
		.filter((b) => b.titles.length)
		.sort((a, b) => Number(loved(b.source)) - Number(loved(a.source)) || lastWatched(b.source).localeCompare(lastWatched(a.source)));
}
