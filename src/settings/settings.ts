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
}

export const DEFAULT_SETTINGS: CineVaultSettings = {
	tmdbApiKey: "",
	libraryRootFolder: "Movies & TV",
	organizeSubfolders: true,
	detailViewMode: "modal",
};
