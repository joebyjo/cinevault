import { describe, expect, it } from "vitest";
import { parseImdbId } from "../src/api/imdb";

describe("parseImdbId", () => {
	it.each([
		["tt0111161", "tt0111161"],
		["TT0111161", "tt0111161"],
		["https://www.imdb.com/title/tt0111161/", "tt0111161"],
		["https://m.imdb.com/title/tt0111161/", "tt0111161"],
		["https://imdb.com/title/tt0111161/reference?ref_=fn_al_tt_1", "tt0111161"],
		["www.imdb.com/title/tt0111161?ref_=nv_sr_srsg_0_tt_1", "tt0111161"],
		["  imdb.com/title/tt0111161/  ", "tt0111161"],
		["nm0000123", null],
		["https://www.imdb.com/name/nm0000123/", null],
		["a random title", null],
	])("%s -> %s", (input, expected) => {
		expect(parseImdbId(input)).toBe(expected);
	});
});
