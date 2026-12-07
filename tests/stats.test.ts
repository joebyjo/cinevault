import { describe, expect, it } from "vitest";
import { addDays, computeStats, rangeBounds } from "../src/data/stats";
import type { MediaEntry } from "../src/data/models";

const entry = (title: string, extra: Partial<MediaEntry> = {}) =>
	({ id: title, title, mediaType: "movie", status: "watched", rating: null, ratingScale: null, watchedDate: null, watchHistory: [], runtime: null, genres: [], ...extra }) as MediaEntry;

const today = "2026-12-07";
const lib = [
	entry("Heat", { director: "Michael Mann", runtime: 170, genres: ["Crime", "Drama"], rating: 5, ratingScale: 5, watchedDate: "2026-12-06", watchHistory: [{ date: "2026-03-01" }, { date: "2026-12-06" }] }),
	entry("Collateral", { director: "Michael Mann", runtime: 120, genres: ["Crime"], rating: 8, ratingScale: 10, watchedDate: "2026-12-05" }),
	entry("Ikiru", { runtime: 143, genres: ["Drama"], rating: 3, ratingScale: 5, watchedDate: "2025-12-01" }),
	entry("Show", { mediaType: "tv", genres: ["Drama"], creators: ["Vince Gilligan"], numberOfEpisodes: 10, episodeRuntime: 48, watchedDate: "2026-12-07" }),
	entry("Other show", { mediaType: "tv", creators: ["Vince Gilligan"], watchedDate: "2020-01-01" }),
	entry("Later", { watchedDate: "2027-01-01" }),
	entry("Unwatched", { status: "watchlist" }),
];

describe("stats", () => {
	it("works out range bounds", () => {
		expect(rangeBounds("year", today)).toEqual({ start: "2026-01-01", prev: { start: "2025-01-01", end: "2025-12-07" } });
		expect(rangeBounds("12m", today)).toEqual({ start: "2025-12-08", prev: { start: "2024-12-08", end: "2025-12-07" } });
		expect(rangeBounds("all", today)).toEqual({ start: null, prev: null });
		expect(addDays("2024-02-28", 1)).toBe("2024-02-29");
	});

	it("counts watches, hours, rating and streak for this year", () => {
		const s = computeStats(lib, "year", today, 5);
		expect(s.watched).toBe(4); // Heat twice, Collateral, Show; future and last year's excluded
		expect(s.previous).toBe(1);
		expect(s.hours).toBe(16); // movies (170 * 2 + 120) + one full show (10 × 48), in hours
		expect(s.avgRating).toBeCloseTo(4.5); // 5/5 and 8/10 on a 5 scale
		expect(s.longestStreak).toBe(3); // 5, 6, 7 December
	});

	it("builds heatmap days and monthly buckets", () => {
		const s = computeStats(lib, "year", today, 5);
		expect(s.heatmap.start).toBe("2026-01-01");
		expect(s.heatmap.days.get("2026-12-06")?.map((e) => e.title)).toEqual(["Heat"]);
		expect(s.periods.unit).toBe("month");
		expect(s.periods.buckets).toHaveLength(12);
		expect(s.periods.buckets.find((b) => b.key === "2026-12")?.count).toBe(3);
	});

	it("groups all time by year", () => {
		const s = computeStats(lib, "all", today, 5);
		expect(s.previous).toBeNull();
		expect(s.periods.buckets.map((b) => b.count)).toEqual([1, 0, 0, 0, 0, 1, 4]); // 2020 … 2026
	});

	it("ranks genres, spreads ratings and finds the top director or creator", () => {
		const s = computeStats(lib, "all", today, 5);
		expect(s.genres.slice(0, 2)).toEqual([
			{ genre: "Drama", count: 3, avgRating: 4 }, // Heat 5, Ikiru 3, Show unrated
			{ genre: "Crime", count: 2, avgRating: 4.5 },
		]);
		expect(s.ratingSpread).toEqual([0, 0, 1, 1, 1]);
		expect(s.rated).toBe(3);
		expect(s.topCreator?.name).toBe("Michael Mann"); // ties go alphabetically: Mann and Gilligan both have 2
		expect(s.topCreator?.entries).toHaveLength(2);
		expect(computeStats(lib, "year", today, 5).topCreator?.name).toBe("Michael Mann"); // Gilligan has 1 this year
	});

	it("handles an empty library", () => {
		const s = computeStats([], "12m", today, 5);
		expect(s).toMatchObject({ watched: 0, previous: 0, hours: 0, avgRating: null, longestStreak: 0, rated: 0, topCreator: null, genres: [] });
		expect(s.periods.buckets).toHaveLength(13); // Dec 2025 … Dec 2026
	});
});
