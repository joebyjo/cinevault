import { languageName } from "./language";

/** How a field change is shown in the review: a one-line summary, plus full before/after when that line can't say it all. */
export interface ChangeSummary {
	text: string;
	detail?: { before: string; after: string };
}

const SHORT = 40;

export function summarizeChange(before: unknown, after: unknown): ChangeSummary {
	if (Array.isArray(before) || Array.isArray(after)) return summarizeList(asArray(before), asArray(after));

	const b = display(before);
	const a = display(after);
	if (b === a) return { text: "Details updated" }; // e.g. a stored language name corrected, same language
	if (b.length <= SHORT && a.length <= SHORT) return { text: `${b} → ${a}` };
	return { text: isEmpty(before) ? "Added" : isEmpty(after) ? "Removed" : "Changed", detail: { before: b, after: a } };
}

function summarizeList(before: unknown[], after: unknown[]): ChangeSummary {
	const key = (v: unknown) => JSON.stringify(v);
	const beforeKeys = new Set(before.map(key));
	const afterKeys = new Set(after.map(key));
	const added = after.filter((v) => !beforeKeys.has(key(v)));
	const removed = before.filter((v) => !afterKeys.has(key(v)));

	// Plain string lists (genres, creators) are short enough to name each item.
	if ([...before, ...after].every((v) => typeof v === "string")) {
		const parts = [...added.map((v) => `+${v}`), ...removed.map((v) => `−${v}`)];
		return { text: parts.length ? parts.join(", ") : "Reordered" };
	}

	const parts = [added.length && `+${added.length}`, removed.length && `−${removed.length}`].filter(Boolean);
	const counts = `${before.length} → ${after.length}`;
	return { text: parts.length ? `${counts} (${parts.join(" / ")})` : "Details updated" };
}

function asArray(v: unknown): unknown[] {
	return Array.isArray(v) ? v : [];
}

function isEmpty(v: unknown): boolean {
	return v === null || v === undefined || v === "";
}

function display(v: unknown): string {
	if (isEmpty(v)) return "(none)";
	if (typeof v === "object" && v && "iso" in v) return languageName(String((v as { iso: unknown }).iso));
	if (typeof v === "object") return JSON.stringify(v);
	return String(v);
}
