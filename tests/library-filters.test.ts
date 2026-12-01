import { describe, expect, it } from "vitest";
import { collectFacets, EMPTY_FILTERS, getVisibleEntries } from "../src/ui/library-filters";
import type { MediaEntry } from "../src/data/models";

const entry = (title: string, extra: Partial<MediaEntry> = {}) =>
	({ id: title, title, mediaType: "movie", status: "watched", dateAdded: "2026-01-01", watchedDate: null, year: null, rating: null, ratingScale: null, genres: [], originalLanguage: null, ...extra }) as MediaEntry;

const ja = { iso: "ja", displayName: "Japanese" };
const en = { iso: "en", displayName: "English" };
const lib = [
	entry("Akira", { genres: ["Animation", "Sci-Fi"], originalLanguage: ja, year: 1988 }),
	entry("Heat", { genres: ["Crime", "Drama"], originalLanguage: en, year: 1995 }),
	entry("Ikiru", { genres: ["Drama"], originalLanguage: ja, year: null }),
];
const base = { tab: "all" as const, query: "", sort: "title" as const, reversed: false, filters: EMPTY_FILTERS };
const titles = (es: MediaEntry[]) => es.map((e) => e.title);

describe("library filters", () => {
	it("matches any selected genre", () => {
		expect(titles(getVisibleEntries(lib, { ...base, filters: { genres: ["Crime", "Animation"], languages: [] } }))).toEqual(["Akira", "Heat"]);
	});
	it("combines genre and language filters", () => {
		expect(titles(getVisibleEntries(lib, { ...base, filters: { genres: ["Drama"], languages: ["ja"] } }))).toEqual(["Ikiru"]);
	});
	it("reverses sort but keeps missing values last", () => {
		expect(titles(getVisibleEntries(lib, { ...base, sort: "release-date" }))).toEqual(["Heat", "Akira", "Ikiru"]);
		expect(titles(getVisibleEntries(lib, { ...base, sort: "release-date", reversed: true }))).toEqual(["Akira", "Heat", "Ikiru"]);
		expect(titles(getVisibleEntries(lib, { ...base, reversed: true }))).toEqual(["Ikiru", "Heat", "Akira"]);
	});
	it("collects sorted, de-duplicated facets", () => {
		expect(collectFacets(lib)).toEqual({
			genres: ["Animation", "Crime", "Drama", "Sci-Fi"],
			languages: [{ iso: "en", label: "English" }, { iso: "ja", label: "Japanese" }],
		});
	});
});
