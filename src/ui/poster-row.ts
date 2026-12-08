import { Notice, setIcon, setTooltip } from "obsidian";
import { TmdbClient } from "../api/tmdb-client";
import { friendlyTmdbErrorMessage } from "../api/tmdb-service";
import type { TMDBSimilarTitle } from "../api/tmdb-types";

export interface PosterRowActions {
	isInLibrary(title: TMDBSimilarTitle): boolean;
	/** Opens the title: its details if it's in the library, else the add flow. */
	open(title: TMDBSimilarTitle): void;
	/** Adds the title to the watchlist. */
	quickAdd(title: TMDBSimilarTitle): Promise<void>;
}

/**
 * A sideways-scrolling row of TMDB titles, each with a + that adds it to the
 * watchlist (a ✓ once it's in the library). The + is always visible, so it
 * works on touch screens too.
 */
export function renderPosterRow(parent: HTMLElement, titles: TMDBSimilarTitle[], actions: PosterRowActions, caption?: (title: TMDBSimilarTitle) => string): HTMLElement {
	const row = parent.createDiv({ cls: "cinevault-poster-row" });
	for (const title of titles) {
		const item = row.createDiv({ cls: "cinevault-poster-item" });

		const open = item.createEl("button", { cls: "cinevault-poster-open", attr: { "aria-label": title.title } });
		const url = TmdbClient.imageUrl(title.posterPath, "w185");
		if (url) open.createEl("img", { attr: { src: url, alt: "", loading: "lazy" } });
		else open.createDiv({ cls: "cinevault-poster-placeholder", text: "🎬" });
		open.addEventListener("click", () => actions.open(title));

		const add = item.createEl("button", { cls: "cinevault-poster-add" });
		const setOwned = (owned: boolean) => {
			setIcon(add, owned ? "check" : "plus");
			add.toggleClass("is-owned", owned);
			add.disabled = owned;
			const label = owned ? `${title.title} is in your library` : `Add ${title.title} to your watchlist`;
			add.setAttr("aria-label", label);
			setTooltip(add, label);
		};
		setOwned(actions.isInLibrary(title));
		add.addEventListener("click", async () => {
			add.disabled = true;
			add.addClass("is-loading");
			setIcon(add, "loader-2");
			try {
				await actions.quickAdd(title);
				setOwned(true);
			} catch (err) {
				new Notice(friendlyTmdbErrorMessage(err));
				setOwned(false);
			} finally {
				add.removeClass("is-loading");
			}
		});

		item.createDiv({ cls: "cinevault-poster-title", text: title.title });
		const sub = caption ? caption(title) : title.year ? String(title.year) : "";
		if (sub) item.createDiv({ cls: "cinevault-poster-sub", text: sub });
	}
	return row;
}
