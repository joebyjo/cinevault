import { describe, expect, it } from "vitest";
import { summarizeChange } from "../src/data/metadata-review";

describe("summarizeChange", () => {
	it("shows short values inline", () => {
		expect(summarizeChange(120, 124)).toEqual({ text: "120 → 124" });
		expect(summarizeChange(null, "abc123")).toEqual({ text: "(none) → abc123" });
	});
	it("collapses long text with full detail", () => {
		const long = "x".repeat(60);
		expect(summarizeChange("old " + long, "new " + long)).toEqual({ text: "Changed", detail: { before: "old " + long, after: "new " + long } });
		expect(summarizeChange(null, long).text).toBe("Added");
	});
	it("names added and removed strings", () => {
		expect(summarizeChange(["Crime", "Drama"], ["Drama", "Thriller"]).text).toBe("+Thriller, −Crime");
		expect(summarizeChange(["A", "B"], ["B", "A"]).text).toBe("Reordered");
	});
	it("counts object list changes", () => {
		const p = (id: number) => ({ id });
		expect(summarizeChange([p(1), p(2)], [p(1), p(3), p(4)]).text).toBe("2 → 3 (+2 / −1)");
		expect(summarizeChange([p(1)], [{ id: 1, x: 1 }]).text).toBe("1 → 1 (+1 / −1)");
	});
	it("shows languages by name", () => {
		expect(summarizeChange({ iso: "ml", displayName: "ml" }, { iso: "ta", displayName: "Tamil" }).text).toBe("Malayalam → Tamil");
		expect(summarizeChange({ iso: "ml", displayName: "ml" }, { iso: "ml", displayName: "Malayalam" }).text).toBe("Details updated");
	});
});
