import { TmdbClient } from "../api/tmdb-client";
import { DEFAULT_MAX_RATING, MediaEntry } from "../data/models";

/** "2026-09-18" -> "Sep 18, 2026", parsed as local calendar values rather
 * than via `new Date(isoString)` (which treats a bare date as UTC and can
 * display one day off depending on the viewer's timezone). */
function formatDisplayDate(isoDate: string): string {
	const [year, month, day] = isoDate.split("-").map(Number);
	if (!year || !month || !day) return isoDate;
	return new Date(year, month - 1, day).toLocaleDateString(undefined, {
		month: "short",
		day: "numeric",
		year: "numeric",
	});
}

function metaLineFor(entry: MediaEntry): string {
	if (entry.status !== "watched") return "Watchlist";

	const parts: string[] = [];
	if (entry.rating !== null) parts.push(`★ ${entry.rating.toFixed(1)}/${entry.ratingScale ?? DEFAULT_MAX_RATING}`);
	parts.push(entry.watchedDate ? `Watched ${formatDisplayDate(entry.watchedDate)}` : "Watched");
	return parts.join(" · ");
}

/** One short line for narrow panes: rating if watched, else "Watchlist". */
function compactStatusFor(entry: MediaEntry): string {
	if (entry.status !== "watched") return "Watchlist";
	return entry.rating !== null ? `★ ${entry.rating.toFixed(1)}/${entry.ratingScale ?? DEFAULT_MAX_RATING}` : "Watched";
}

export function renderMediaCard(container: HTMLElement, entry: MediaEntry, onClick: (entry: MediaEntry) => void): void {
	const card = container.createDiv({ cls: "cinevault-card", attr: { role: "button", tabindex: "0" } });

	const posterEl = card.createDiv({ cls: "cinevault-card-poster" });
	const posterUrl = TmdbClient.imageUrl(entry.posterPath, "w185");
	if (posterUrl) {
		const img = posterEl.createEl("img");
		img.src = posterUrl;
		img.loading = "lazy";
		img.alt = entry.title;
	} else {
		posterEl.createDiv({ cls: "cinevault-poster-placeholder", text: "🎬" });
	}

	const infoEl = card.createDiv({ cls: "cinevault-card-info" });
	infoEl.createDiv({ text: entry.title, cls: "cinevault-card-title" });
	infoEl.createDiv({ text: entry.year ? String(entry.year) : "", cls: "cinevault-card-year" });
	infoEl.createDiv({ text: metaLineFor(entry), cls: "cinevault-card-meta" });
	infoEl.createDiv({ text: [entry.year, compactStatusFor(entry)].filter(Boolean).join(" · "), cls: "cinevault-card-compact" });

	makeActivatable(card, () => onClick(entry));
}

/** Compact list-view row: thumbnail, title/year, type and genres, rating/watched. */
export function renderMediaRow(container: HTMLElement, entry: MediaEntry, onClick: (entry: MediaEntry) => void): void {
	const row = container.createDiv({ cls: "cinevault-row", attr: { role: "button", tabindex: "0" } });

	const thumb = row.createDiv({ cls: "cinevault-row-poster" });
	const posterUrl = TmdbClient.imageUrl(entry.posterPath, "w92");
	if (posterUrl) {
		const img = thumb.createEl("img");
		img.src = posterUrl;
		img.loading = "lazy";
		img.alt = "";
	} else {
		thumb.createDiv({ cls: "cinevault-poster-placeholder", text: "🎬" });
	}

	const main = row.createDiv({ cls: "cinevault-row-main" });
	const titleLine = main.createDiv({ cls: "cinevault-row-title" });
	titleLine.createSpan({ text: entry.title });
	if (entry.year) titleLine.createSpan({ text: ` (${entry.year})`, cls: "cinevault-row-year" });
	const sub = main.createDiv({ cls: "cinevault-row-sub" });
	sub.createSpan({ text: entry.mediaType === "tv" ? "TV" : "Movie", cls: "cinevault-row-type" });
	if (entry.genres.length) sub.createSpan({ text: entry.genres.slice(0, 3).join(", "), cls: "cinevault-row-genres" });
	sub.createSpan({ text: compactStatusFor(entry), cls: "cinevault-row-compact" });

	row.createDiv({ text: metaLineFor(entry), cls: "cinevault-row-meta" });

	makeActivatable(row, () => onClick(entry));
}

function makeActivatable(el: HTMLElement, activate: () => void): void {
	el.addEventListener("click", activate);
	el.addEventListener("keydown", (evt) => {
		if (evt.key === "Enter" || evt.key === " ") {
			evt.preventDefault();
			activate();
		}
	});
}
