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
}

export const DEFAULT_SETTINGS: CineVaultSettings = {
	tmdbApiKey: "",
	libraryRootFolder: "Movies & TV",
	organizeSubfolders: true,
};
