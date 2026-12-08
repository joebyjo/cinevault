import { describe, expect, it } from "vitest";
import { TmdbService } from "../src/api/tmdb-service";

describe("TMDB lists", () => {
	it("normalizes and caches a list", async () => {
		const service = new TmdbService(() => "key");
		let calls = 0;
		(service as unknown as { client: unknown }).client = {
			getTrending: async () => {
				calls++;
				return { results: [{ id: 1, name: "Show", poster_path: "/p.jpg", first_air_date: "2026-11-01" }, { id: 2, name: "Undated", poster_path: null }] };
			},
		};
		const list = { kind: "trending", mediaType: "tv" } as const;
		expect(service.peekList(list)).toBeUndefined();
		expect(await service.getList(list)).toEqual([
			{ tmdbId: 1, mediaType: "tv", title: "Show", year: 2026, posterPath: "/p.jpg", releaseDate: "2026-11-01" },
			{ tmdbId: 2, mediaType: "tv", title: "Undated", year: null, posterPath: null },
		]);
		await service.getList(list);
		expect(calls).toBe(1);
		expect(service.peekList(list)).toHaveLength(2);
		expect(service.peekList({ kind: "trending", mediaType: "movie" })).toBeUndefined();
	});
});
