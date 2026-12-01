import { languageName } from "../data/language";
import type { MediaEntry } from "../data/models";

export type LibraryTab = "all" | "movie" | "tv" | "watchlist" | "watched";
export type SortOption = "recently-added" | "recently-watched" | "title" | "release-date" | "rating";
export type LibraryLayout = "grid" | "list";

/** Active facet filters. Empty arrays mean "no filter"; multiple genres match ANY of them. */
export interface LibraryFilters {
	genres: string[];
	languages: string[]; // ISO codes
}

export const EMPTY_FILTERS: LibraryFilters = { genres: [], languages: [] };

export interface LibraryQuery {
	tab: LibraryTab;
	query: string;
	sort: SortOption;
	/** Flips the sort's natural order (newest/highest/A–Z first). Missing values still sort last. */
	reversed: boolean;
	filters: LibraryFilters;
}

export const LIBRARY_TABS: { id: LibraryTab; label: string }[] = [
	{ id: "all", label: "All" },
	{ id: "movie", label: "Movies" },
	{ id: "tv", label: "TV" },
	{ id: "watchlist", label: "Watchlist" },
	{ id: "watched", label: "Watched" },
];

export const SORT_OPTIONS: { id: SortOption; label: string }[] = [
	{ id: "recently-added", label: "Recently added" },
	{ id: "recently-watched", label: "Recently watched" },
	{ id: "title", label: "Title" },
	{ id: "release-date", label: "Release date" },
	{ id: "rating", label: "Rating" },
];

export function filterEntries(entries: MediaEntry[], tab: LibraryTab, query: string, filters: LibraryFilters = EMPTY_FILTERS): MediaEntry[] {
	let result = entries;

	if (tab === "movie" || tab === "tv") {
		result = result.filter((e) => e.mediaType === tab);
	} else if (tab === "watchlist" || tab === "watched") {
		result = result.filter((e) => e.status === tab);
	}

	const trimmed = query.trim().toLowerCase();
	if (trimmed) {
		result = result.filter((e) => e.title.toLowerCase().includes(trimmed));
	}

	if (filters.genres.length) {
		result = result.filter((e) => e.genres.some((g) => filters.genres.includes(g)));
	}
	if (filters.languages.length) {
		result = result.filter((e) => !!e.originalLanguage && filters.languages.includes(e.originalLanguage.iso));
	}

	return result;
}

/** The genres and languages present in the library, for building the filter menu. */
export function collectFacets(entries: MediaEntry[]): { genres: string[]; languages: { iso: string; label: string }[] } {
	const genres = new Set<string>();
	const languages = new Map<string, string>();
	for (const e of entries) {
		e.genres.forEach((g) => genres.add(g));
		// Named from the code, not the stored name, so one stale note can't change the label.
		if (e.originalLanguage?.iso) languages.set(e.originalLanguage.iso, languageName(e.originalLanguage.iso));
	}
	return {
		genres: [...genres].sort((a, b) => a.localeCompare(b)),
		languages: [...languages].map(([iso, label]) => ({ iso, label })).sort((a, b) => a.label.localeCompare(b.label)),
	};
}

export function sortEntries(entries: MediaEntry[], sort: SortOption, reversed = false): MediaEntry[] {
	const sorted = [...entries];
	const dir = reversed ? -1 : 1;

	switch (sort) {
		case "recently-added":
			sorted.sort((a, b) => dir * b.dateAdded.localeCompare(a.dateAdded));
			break;
		case "recently-watched":
			sorted.sort((a, b) => compareNullableStringDesc(a.watchedDate, b.watchedDate, dir));
			break;
		case "title":
			sorted.sort((a, b) => dir * a.title.localeCompare(b.title));
			break;
		case "release-date":
			sorted.sort((a, b) => compareNullableNumberDesc(a.year, b.year, dir));
			break;
		case "rating":
			sorted.sort((a, b) => compareNullableNumberDesc(normalizedRating(a), normalizedRating(b), dir));
			break;
	}

	return sorted;
}

/** Convenience wrapper — the one function LibraryView calls per render. */
export function getVisibleEntries(entries: MediaEntry[], q: LibraryQuery): MediaEntry[] {
	return sortEntries(filterEntries(entries, q.tab, q.query, q.filters), q.sort, q.reversed);
}

/** A rating as a 0–1 fraction of its own recorded scale, purely for a fair
 * comparison when sorting — entries rated under different maximums (e.g.
 * one at /5, another at /10) are never converted or persisted, only
 * ranked relative to each other at sort time. */
function normalizedRating(entry: MediaEntry): number | null {
	if (entry.rating === null || !entry.ratingScale) return null;
	return entry.rating / entry.ratingScale;
}

// null/undefined values always sort to the end, regardless of direction.
function compareNullableStringDesc(a: string | null, b: string | null, dir = 1): number {
	if (a === null && b === null) return 0;
	if (a === null) return 1;
	if (b === null) return -1;
	return dir * b.localeCompare(a);
}

function compareNullableNumberDesc(a: number | null | undefined, b: number | null | undefined, dir = 1): number {
	const aVal = a ?? null;
	const bVal = b ?? null;
	if (aVal === null && bVal === null) return 0;
	if (aVal === null) return 1;
	if (bVal === null) return -1;
	return dir * (bVal - aVal);
}