import { describe, expect, it } from "vitest";
import { diffMetadata, METADATA_FIELDS, structuralEqual } from "../src/data/metadata";
import type { MediaEntry } from "../src/data/models";

const entry = (overrides: Partial<MediaEntry> = {}): MediaEntry => ({
	id: "movie-1", tmdbId: 1, mediaType: "movie", title: "Old", year: 2020,
	status: "watchlist", rating: null, ratingScale: null, watchedDate: null,
	watchCount: 0, dateAdded: "2020-01-01", review: null, posterPath: null,
	backdropPath: null, genres: ["Drama"], overview: "Old overview", runtime: 90,
	cast: [], originalLanguage: null, trailerKey: null, similar: [], filePath: "x.md",
	...overrides,
});

const payload = { ...entry(), title: "New", overview: "New overview", mediaType: "movie" as const, posterPath: "/p.jpg", backdropPath: null, genres: ["Drama"], runtime: 90, cast: [], originalLanguage: null, trailerKey: null, similar: [] };

describe("metadata diff", () => {
	it("is empty when values are unchanged", () => {
		const result = diffMetadata(METADATA_FIELDS, entry(), { ...payload, title: "Old", overview: "Old overview", posterPath: null } as never);
		expect(result.patch).toEqual({});
	});
	it("contains only changed fields", () => {
		const result = diffMetadata(METADATA_FIELDS, entry(), payload as never);
		expect(result.changed).toEqual(["title", "posterPath", "overview"]);
		expect(result.patch).toEqual({ title: "New", poster_path: "/p.jpg", overview: "New overview" });
	});
	it("keeps missing values by default and clears explicitly", () => {
		const withoutTrailer = { ...payload, trailerKey: undefined } as never;
		expect(diffMetadata(METADATA_FIELDS, entry({ trailerKey: "abc" }), withoutTrailer).patch).not.toHaveProperty("trailer_key");
		expect(diffMetadata(METADATA_FIELDS, entry({ trailerKey: "abc" }), withoutTrailer, "clear").patch).toHaveProperty("trailer_key", undefined);
	});
	it("respects movie and TV applicability", () => {
		const tv = entry({ mediaType: "tv", runtime: null });
		const tvPayload = { ...payload, mediaType: "tv" as const, runtime: null, numberOfSeasons: 2, numberOfEpisodes: 10, creators: ["A"] } as never;
		const result = diffMetadata(METADATA_FIELDS, tv, tvPayload);
		expect(result.changed).toContain("numberOfSeasons");
		expect(result.changed).not.toContain("runtime");
	});
	it("structurally compares nested values", () => {
		expect(structuralEqual([{ a: 1 }], [{ a: 1 }])).toBe(true);
	});
	it("retains cast profile and similar poster paths in refresh patches", () => {
		const cast = [{ tmdbPersonId: 7, name: "Actor", character: "Role", profilePath: "/actor.jpg" }];
		const similar = [{ tmdbId: 8, mediaType: "movie" as const, title: "Similar", year: 2021, posterPath: "/similar.jpg" }];
		const castFrontmatter = METADATA_FIELDS.find((field) => field.id === "cast")?.toFrontmatter(cast);
		const similarFrontmatter = METADATA_FIELDS.find((field) => field.id === "similar")?.toFrontmatter(similar);
		expect(castFrontmatter).toEqual({ cast: [{ tmdb_person_id: 7, name: "Actor", character: "Role", profile_path: "/actor.jpg" }] });
		expect(similarFrontmatter).toEqual({ similar: [{ tmdb_id: 8, media_type: "movie", title: "Similar", year: 2021, poster_path: "/similar.jpg" }] });
	});
});

describe("registry safety", () => {
	it("does not claim user-owned keys", () => {
		expect(METADATA_FIELDS.flatMap((field) => field.frontmatterKeys)).not.toContain("rating");
		expect(METADATA_FIELDS.flatMap((field) => field.frontmatterKeys)).not.toContain("tmdb_id");
	});
	it("extractors tolerate partial payloads", () => {
		for (const field of METADATA_FIELDS) expect(() => field.extract({} as never, entry())).not.toThrow();
	});
});
