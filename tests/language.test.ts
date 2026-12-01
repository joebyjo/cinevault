import { describe, expect, it } from "vitest";
import { languageName } from "../src/data/language";
import { collectFacets } from "../src/ui/library-filters";
import type { MediaEntry } from "../src/data/models";

describe("languageName", () => {
	it("names ISO codes and TMDB's special codes", () => {
		expect(["ml", "ja", "en", "cn", "xx"].map(languageName)).toEqual(["Malayalam", "Japanese", "English", "Cantonese", "No language"]);
	});
	it("falls back to the code for unknown or malformed codes", () => {
		expect(languageName("zz")).toBe("zz");
		expect(languageName("not a code")).toBe("not a code");
	});
	it("labels filter facets from the code, ignoring stale stored names", () => {
		const e = (name: string) => ({ genres: [], originalLanguage: { iso: "ml", displayName: name } }) as unknown as MediaEntry;
		expect(collectFacets([e("Malayalam"), e("ml")]).languages).toEqual([{ iso: "ml", label: "Malayalam" }]);
	});
});
