import { describe, expect, it } from "vitest";
import { currentWatch, formatWatchLine, parseWatchLog, updateWatch, watchDates } from "../src/data/watch-history";

describe("watch history", () => {
	it("parses the lines rewatches have always written", () => {
		const log = ["- 2026-01-02", "- 2026-03-04 — ★4.5/5", "- 2026-05-06 — ★8.0/10 — with — dashes", "Some note I wrote", "* 2026-07-08 — loved it"].join("\n");
		expect(parseWatchLog(log)).toEqual([
			{ date: "2026-01-02" },
			{ date: "2026-03-04", rating: 4.5, ratingScale: 5 },
			{ date: "2026-05-06", rating: 8, ratingScale: 10, note: "with — dashes" },
			{ date: "2026-07-08", note: "loved it" },
		]);
		expect(parseWatchLog(null)).toEqual([]);
	});

	it("formats lines it can read back", () => {
		const watch = { date: "2026-03-04", rating: 4, ratingScale: 5, note: "again" };
		expect(formatWatchLine(watch)).toBe("- 2026-03-04 — ★4.0/5 — again");
		expect(parseWatchLog(formatWatchLine(watch))).toEqual([watch]);
	});

	it("adds the frontmatter date when the log doesn't have it", () => {
		expect(watchDates({ watchedDate: "2026-02-01", watchHistory: [{ date: "2026-03-01" }] })).toEqual(["2026-02-01", "2026-03-01"]);
		expect(watchDates({ watchedDate: "2026-03-01", watchHistory: [{ date: "2026-03-01" }] })).toEqual(["2026-03-01"]);
		expect(watchDates({ watchedDate: null })).toEqual([]);
	});

	it("describes the current watch only when there's a date", () => {
		expect(currentWatch({ watchedDate: "2026-01-01", rating: 3, ratingScale: 5 })).toEqual({ date: "2026-01-01", rating: 3, ratingScale: 5 });
		expect(currentWatch({ watchedDate: "2026-01-01", rating: null, ratingScale: null })).toEqual({ date: "2026-01-01" });
		expect(currentWatch({ watchedDate: null, rating: 3, ratingScale: 5 })).toBeNull();
	});

	it("updates only the latest line for a date", () => {
		const lines = ["- 2026-01-01 — ★3.0/5", "my own note", "- 2026-01-01 — ★4.0/5 — second"];
		expect(updateWatch(lines, "2026-01-01", { date: "2026-01-02" })).toEqual(["- 2026-01-01 — ★3.0/5", "my own note", "- 2026-01-02 — ★4.0/5 — second"]);
		expect(updateWatch(lines, "2026-01-01", { rating: undefined, ratingScale: undefined })[2]).toBe("- 2026-01-01 — second");
		expect(updateWatch(lines, "2030-01-01", { date: "2030-01-02" })).toEqual(lines);
	});
});
