import type { MediaEntry } from "./models";
import { watchDates } from "./watch-history";

export type StatsRange = "year" | "12m" | "all";

export const STATS_RANGES: { id: StatsRange; label: string }[] = [
	{ id: "year", label: "This year" },
	{ id: "12m", label: "12 months" },
	{ id: "all", label: "All time" },
];

export interface WatchEvent {
	entry: MediaEntry;
	date: string; // ISO date
}

export interface LibraryStats {
	watched: number;
	/** Watches in the previous period of the same length; null for All time. */
	previous: number | null;
	/** Movies plus TV, where a TV watch counts the whole show (episodes × episode length). */
	hours: number;
	/** Average rating of the titles watched in range, on `maxRating`. */
	avgRating: number | null;
	longestStreak: number;
	/** Watch days for the heatmap: always a year or less, ending today. */
	heatmap: { start: string; end: string; days: Map<string, MediaEntry[]> };
	/** Watches per month (per year for All time), oldest first. */
	periods: { unit: "month" | "year"; buckets: { key: string; count: number }[] };
	/** Titles watched in range, per genre, most first. */
	genres: { genre: string; count: number; avgRating: number | null }[];
	/** How many rated titles fall on each whole star, 1…maxRating. */
	ratingSpread: number[];
	rated: number;
	/** The director (movies) or creator (TV) with the most titles watched in range, if 2+. */
	topCreator: { name: string; entries: MediaEntry[] } | null;
}

/** Today's date in the user's own time zone, as an ISO date. */
export function localToday(): string {
	const d = new Date();
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function addDays(iso: string, days: number): string {
	const d = new Date(`${iso}T00:00:00Z`);
	d.setUTCDate(d.getUTCDate() + days);
	return d.toISOString().slice(0, 10);
}

/** Inclusive start (null = no limit) and end of a range, plus the period before it. */
export function rangeBounds(range: StatsRange, today: string): { start: string | null; prev: { start: string; end: string } | null } {
	if (range === "all") return { start: null, prev: null };
	if (range === "year") {
		const year = Number(today.slice(0, 4));
		return { start: `${year}-01-01`, prev: { start: `${year - 1}-01-01`, end: `${year - 1}${today.slice(4)}` } };
	}
	return { start: addDays(today, -364), prev: { start: addDays(today, -729), end: addDays(today, -365) } };
}

export function watchEvents(entries: MediaEntry[]): WatchEvent[] {
	return entries.flatMap((entry) => watchDates(entry).map((date) => ({ entry, date })));
}

function minutesOf(e: MediaEntry): number {
	if (e.mediaType === "movie") return e.runtime ?? 0;
	// shortcut: assumes the whole show was watched; per-episode tracking would make this exact.
	return (e.episodeRuntime ?? 0) * (e.numberOfEpisodes ?? 0);
}

function creatorsOf(e: MediaEntry): string[] {
	return e.mediaType === "movie" ? (e.director ? [e.director] : []) : e.creators ?? [];
}

function normalizedRating(e: MediaEntry): number | null {
	return e.rating !== null && e.ratingScale ? e.rating / e.ratingScale : null;
}

function average(values: number[]): number | null {
	return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
}

function avgRatingOf(entries: MediaEntry[], maxRating: number): number | null {
	const avg = average(entries.map(normalizedRating).filter((r): r is number => r !== null));
	return avg === null ? null : avg * maxRating;
}

function longestStreak(dates: string[]): number {
	const days = [...new Set(dates)].sort();
	let best = 0;
	let run = 0;
	days.forEach((day, i) => {
		run = i > 0 && addDays(days[i - 1], 1) === day ? run + 1 : 1;
		best = Math.max(best, run);
	});
	return best;
}

function periods(events: WatchEvent[], range: StatsRange, start: string | null, today: string): LibraryStats["periods"] {
	const unit = range === "all" ? "year" : "month";
	const keyOf = (date: string) => (unit === "year" ? date.slice(0, 4) : date.slice(0, 7));
	const counts = new Map<string, number>();
	events.forEach((e) => counts.set(keyOf(e.date), (counts.get(keyOf(e.date)) ?? 0) + 1));

	const keys: string[] = [];
	if (unit === "year") {
		const first = events.length ? Math.min(...events.map((e) => Number(e.date.slice(0, 4)))) : Number(today.slice(0, 4));
		for (let y = first; y <= Number(today.slice(0, 4)); y++) keys.push(String(y));
	} else {
		let [y, m] = (start ?? today).slice(0, 7).split("-").map(Number);
		const end = today.slice(0, 7);
		for (let key = ""; key !== end; m++) {
			if (m > 12) { m = 1; y++; }
			key = `${y}-${String(m).padStart(2, "0")}`;
			keys.push(key);
		}
	}
	return { unit, buckets: keys.map((key) => ({ key, count: counts.get(key) ?? 0 })) };
}

export function computeStats(entries: MediaEntry[], range: StatsRange, today: string, maxRating: number): LibraryStats {
	const all = watchEvents(entries).filter((e) => e.date <= today);
	const { start, prev } = rangeBounds(range, today);
	const events = all.filter((e) => start === null || e.date >= start);
	const titles = [...new Set(events.map((e) => e.entry))];

	const heatStart = range === "year" ? `${today.slice(0, 4)}-01-01` : addDays(today, -364);
	const days = new Map<string, MediaEntry[]>();
	for (const e of all) if (e.date >= heatStart) days.set(e.date, [...(days.get(e.date) ?? []), e.entry]);

	const byGenre = new Map<string, MediaEntry[]>();
	titles.forEach((t) => t.genres.forEach((g) => byGenre.set(g, [...(byGenre.get(g) ?? []), t])));
	const genres = [...byGenre]
		.map(([genre, list]) => ({ genre, count: list.length, avgRating: avgRatingOf(list, maxRating) }))
		.sort((a, b) => b.count - a.count || a.genre.localeCompare(b.genre));

	const ratingSpread = new Array<number>(maxRating).fill(0);
	let rated = 0;
	for (const t of titles) {
		const r = normalizedRating(t);
		if (r === null) continue;
		rated++;
		// Whole-star buckets: 4–4.5★ count as 4★; ½★ counts as 1★.
		ratingSpread[Math.min(maxRating, Math.max(1, Math.floor(r * maxRating + 1e-9))) - 1]++;
	}

	const byCreator = new Map<string, MediaEntry[]>();
	titles.forEach((t) => creatorsOf(t).forEach((name) => byCreator.set(name, [...(byCreator.get(name) ?? []), t])));
	const [creator] = [...byCreator].filter(([, list]) => list.length >= 2).sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));

	return {
		watched: events.length,
		previous: prev ? all.filter((e) => e.date >= prev.start && e.date <= prev.end).length : null,
		hours: Math.round(events.reduce((sum, e) => sum + minutesOf(e.entry), 0) / 60),
		avgRating: avgRatingOf(titles, maxRating),
		longestStreak: longestStreak(events.map((e) => e.date)),
		heatmap: { start: heatStart, end: today, days },
		periods: periods(events, range, start, today),
		genres,
		ratingSpread,
		rated,
		topCreator: creator ? { name: creator[0], entries: creator[1] } : null,
	};
}
