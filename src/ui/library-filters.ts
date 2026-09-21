import type { MediaEntry } from "../data/models";

export type LibraryTab = "all" | "movie" | "tv" | "watchlist" | "watched";
export type SortOption = "recently-added" | "recently-watched" | "title" | "release-date" | "rating";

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

export function filterEntries(entries: MediaEntry[], tab: LibraryTab, query: string): MediaEntry[] {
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

	return result;
}

export function sortEntries(entries: MediaEntry[], sort: SortOption): MediaEntry[] {
	const sorted = [...entries];

	switch (sort) {
		case "recently-added":
			sorted.sort((a, b) => b.dateAdded.localeCompare(a.dateAdded));
			break;
		case "recently-watched":
			sorted.sort((a, b) => compareNullableStringDesc(a.watchedDate, b.watchedDate));
			break;
		case "title":
			sorted.sort((a, b) => a.title.localeCompare(b.title));
			break;
		case "release-date":
			sorted.sort((a, b) => compareNullableNumberDesc(a.year, b.year));
			break;
		case "rating":
			sorted.sort((a, b) => compareNullableNumberDesc(normalizedRating(a), normalizedRating(b)));
			break;
	}

	return sorted;
}

/** Convenience wrapper — the one function LibraryView calls per render. */
export function getVisibleEntries(
	entries: MediaEntry[],
	tab: LibraryTab,
	query: string,
	sort: SortOption
): MediaEntry[] {
	return sortEntries(filterEntries(entries, tab, query), sort);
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
function compareNullableStringDesc(a: string | null, b: string | null): number {
	if (a === null && b === null) return 0;
	if (a === null) return 1;
	if (b === null) return -1;
	return b.localeCompare(a);
}

function compareNullableNumberDesc(a: number | null | undefined, b: number | null | undefined): number {
	const aVal = a ?? null;
	const bVal = b ?? null;
	if (aVal === null && bVal === null) return 0;
	if (aVal === null) return 1;
	if (bVal === null) return -1;
	return bVal - aVal;
}