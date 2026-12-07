import type { LibraryLayout, SortOption } from "../ui/library-filters";
import type { StatsRange } from "../data/stats";

export type DetailViewMode = "tab" | "modal";

export interface CineVaultSettings {
	/** TMDB v3 API key. Stored in this plugin's data.json — see .gitignore. */
	tmdbApiKey: string;

	/** Vault-relative folder where movie/TV notes are stored. */
	libraryRootFolder: string;

	/**
	 * When true, notes are split into "Movies" and "TV Shows" subfolders
	 * inside libraryRootFolder. When false, everything is stored flat.
	 */
	organizeSubfolders: boolean;

	/**
	 * How clicking a poster opens its details: a workspace tab/leaf
	 * (DetailView, one tab per title) or a Modal (DetailModal, dismissed
	 * back to whatever was already open). Both share the same rendering
	 * and actions via DetailContent.
	 */
	detailViewMode: DetailViewMode;

	/**
	 * The top of the rating scale (always in 0.5 steps from 0.5 up to
	 * this). Only affects ratings created/edited from now on — existing
	 * entries keep whatever scale they were recorded under (MediaEntry.
	 * ratingScale), never silently rescaled. See ARCHITECTURE.md.
	 */
	maxRating: number;

	/** Subfolder name for movies, used when organizeSubfolders is true. */
	moviesFolderName: string;

	/** Subfolder name for TV shows, used when organizeSubfolders is true. */
	tvShowsFolderName: string;

	/** Library view sort, direction and layout — remembered between sessions. */
	librarySort: SortOption;
	librarySortReversed: boolean;
	libraryLayout: LibraryLayout;

	/** Dashboard Stats tab range — remembered between sessions. */
	statsRange: StatsRange;

	/** Optional Notion integration token used only by the one-time importer. */
	notionApiToken: string;

	/** Optional Notion database ID used only by the one-time importer. */
	notionDatabaseId: string;
}

export const DEFAULT_SETTINGS: CineVaultSettings = {
	tmdbApiKey: "",
	libraryRootFolder: "Movies & TV",
	organizeSubfolders: true,
	detailViewMode: "tab",
	maxRating: 5,
	moviesFolderName: "Movies",
	tvShowsFolderName: "TV Shows",
	notionApiToken: "",
	notionDatabaseId: "",
	librarySort: "recently-added",
	librarySortReversed: false,
	libraryLayout: "grid",
	statsRange: "year",
};
