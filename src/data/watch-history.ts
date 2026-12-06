import type { MediaEntry, WatchEntry } from "./models";

// Matches the note's Watch Log lines: "- 2026-11-02 — ★4.0/5 — a note", where the rating and note are optional.
const LINE = /^\s*[-*]\s*(\d{4}-\d{2}-\d{2})(?:\s*—\s*★\s*(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?))?(?:\s*—\s*(.*?))?\s*$/;

export function formatWatchLine(watch: WatchEntry): string {
	const stars = watch.rating !== undefined && watch.ratingScale !== undefined ? ` — ★${watch.rating.toFixed(1)}/${watch.ratingScale}` : "";
	const note = watch.note ? ` — ${watch.note}` : "";
	return `- ${watch.date}${stars}${note}`;
}

/** Lines that aren't watch entries (headings, hand-written notes) are ignored, not dropped from the note. */
export function parseWatchLine(line: string): WatchEntry | null {
	const m = LINE.exec(line);
	if (!m) return null;
	const watch: WatchEntry = { date: m[1] };
	if (m[2] !== undefined) {
		watch.rating = Number(m[2]);
		watch.ratingScale = Number(m[3]);
	}
	if (m[4]) watch.note = m[4];
	return watch;
}

export function parseWatchLog(text: string | null): WatchEntry[] {
	return (text ?? "").split("\n").map(parseWatchLine).filter((w): w is WatchEntry => w !== null);
}

/**
 * Every dated watch of an entry, oldest first: the Watch Log plus the
 * frontmatter watched_date when the log doesn't already have it (notes
 * from before the first watch was logged).
 */
export function watchDates(entry: Pick<MediaEntry, "watchedDate" | "watchHistory">): string[] {
	const dates = (entry.watchHistory ?? []).map((w) => w.date);
	if (entry.watchedDate && !dates.includes(entry.watchedDate)) dates.push(entry.watchedDate);
	return dates.sort();
}

/** The watch an entry's frontmatter describes, in Watch Log form. */
export function currentWatch(entry: Pick<MediaEntry, "watchedDate" | "rating" | "ratingScale">): WatchEntry | null {
	if (!entry.watchedDate) return null;
	const watch: WatchEntry = { date: entry.watchedDate };
	if (entry.rating !== null && entry.ratingScale !== null) {
		watch.rating = entry.rating;
		watch.ratingScale = entry.ratingScale;
	}
	return watch;
}

/** Updates the most recent log line dated `date`, keeping whatever `changes` doesn't set. */
export function updateWatch(lines: string[], date: string, changes: Partial<WatchEntry>): string[] {
	const next = [...lines];
	for (let i = next.length - 1; i >= 0; i--) {
		const watch = parseWatchLine(next[i]);
		if (watch?.date === date) {
			next[i] = formatWatchLine({ ...watch, ...changes });
			break;
		}
	}
	return next;
}
