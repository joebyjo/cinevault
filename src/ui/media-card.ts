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

	const activate = () => onClick(entry);
	card.addEventListener("click", activate);
	card.addEventListener("keydown", (evt) => {
		if (evt.key === "Enter" || evt.key === " ") {
			evt.preventDefault();
			activate();
		}
	});
}
