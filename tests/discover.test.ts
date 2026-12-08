import { describe, expect, it } from "vitest";
import { becauseYouWatchedSources, pickTonight, seededIndex } from "../src/data/discover";
import { libraryFacts, TriviaService, type TriviaProvider } from "../src/data/trivia";
import type { MediaEntry } from "../src/data/models";

const entry = (title: string, extra: Partial<MediaEntry> = {}) =>
	({ id: `movie-${title}`, tmdbId: 0, title, mediaType: "movie", status: "watched", rating: null, ratingScale: null, watchedDate: "2026-01-01", watchHistory: [], runtime: null, genres: [], year: null, dateAdded: "2026-01-01T00:00:00Z", similar: [], ...extra }) as MediaEntry;
const rec = (tmdbId: number) => ({ tmdbId, mediaType: "movie" as const, title: `Rec ${tmdbId}`, year: 2000, posterPath: null });

describe("tonight's pick", () => {
	const list = [entry("A", { status: "watchlist", runtime: 100 }), entry("B", { status: "watchlist", runtime: 150 }), entry("C", { status: "watchlist", mediaType: "tv" }), entry("D")];

	it("is stable for a seed and only picks from the watchlist", () => {
		const pick = pickTonight(list, "2026-12-07:0", { under2h: false });
		expect(pick?.status).toBe("watchlist");
		expect(pickTonight([...list].reverse(), "2026-12-07:0", { under2h: false })).toBe(pick);
	});

	it("keeps only movies of 2h or less with the filter on", () => {
		for (let i = 0; i < 10; i++) expect(pickTonight(list, `seed${i}`, { under2h: true })?.title).toBe("A");
		expect(pickTonight([entry("D")], "x", { under2h: false })).toBeNull();
	});

	it("spreads seeds across the pool", () => {
		const hits = new Set(Array.from({ length: 50 }, (_, i) => seededIndex(`s${i}`, 3)));
		expect(hits).toEqual(new Set([0, 1, 2]));
	});
});

describe("because you watched", () => {
	it("puts loved titles first, then recent ones, and drops owned recommendations", () => {
		const owned = entry("Owned", { id: "movie-2" });
		const lib = [
			entry("Recent", { watchedDate: "2026-06-01", similar: [rec(1)] }),
			entry("Loved", { rating: 4.5, ratingScale: 5, watchedDate: "2025-01-01", similar: [rec(2), rec(3)] }),
			entry("Older", { watchedDate: "2025-06-01", similar: [rec(4)] }),
			entry("AllOwned", { similar: [rec(2)] }),
			owned,
		];
		const sources = becauseYouWatchedSources(lib);
		expect(sources.map((s) => s.source.title)).toEqual(["Loved", "Recent", "Older"]);
		expect(sources[0].titles.map((t) => t.tmdbId)).toEqual([3]);
	});
});

describe("trivia", () => {
	it("makes facts from the library", () => {
		const target = entry("Thief", { status: "watchlist", director: "Michael Mann", year: 1981, dateAdded: "2026-12-01T10:00:00Z", runtime: 123, originalLanguage: { iso: "en", displayName: "English" } });
		const lib = [
			target,
			entry("Heat", { director: "Michael Mann", rating: 5, ratingScale: 5, runtime: 170 }),
			entry("Collateral", { director: "Michael Mann", rating: 8, ratingScale: 10, runtime: 120, year: 1981 }),
			entry("Other", { year: 1981, runtime: 90 }),
			entry("M1", { runtime: 100 }),
			entry("M2", { runtime: 95 }),
		];
		expect(libraryFacts(target, lib, 5, "2026-12-07")).toEqual([
			"It's been on your watchlist for 6 days.",
			"You've watched 2 other films by Michael Mann, rating them 4.5★ on average.",
			"You've watched 2 other titles from 1981.",
			"At 2h 3m, it's longer than 80% of the movies you've watched.",
		]);
	});

	it("pools providers, skips failures and is stable per seed", async () => {
		const provider = (id: string, facts: string[] | Error, configured = true): TriviaProvider => ({
			id, label: id, isConfigured: () => configured,
			getFacts: async () => { if (facts instanceof Error) throw facts; return facts.map((text) => ({ text, source: id })); },
		});
		const warn = console.warn;
		console.warn = () => {};
		const service = new TriviaService([provider("a", ["a1"]), provider("b", new Error("down")), provider("c", ["c1", "c2"]), provider("off", ["x"], false)]);
		const target = entry("T");
		const fact = await service.getFact(target, "seed");
		console.warn = warn;
		expect(["a1", "c1", "c2"]).toContain(fact?.text);
		expect(await service.getFact(target, "seed")).toEqual(fact);
		expect(await new TriviaService([]).getFact(target, "seed")).toBeNull();
	});
});
