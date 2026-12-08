/**
 * TMDB-facing types, split into two groups:
 *
 *  - Raw wire shapes (TMDBRaw*) that mirror TMDB's actual JSON responses
 *    field-for-field (snake_case). Only TmdbClient touches these.
 *  - Normalized shapes (TMDBSearchResult, TMDBMovieDetails, TMDBTVDetails)
 *    that TmdbService produces from the raw shapes. These are what the
 *    rest of the app (Repository, UI) is allowed to depend on.
 *
 * Deliberately independent of src/data/models.ts — the api/ layer does not
 * import from the data/ layer, even for the trivial "movie" | "tv" union,
 * to keep the two layers fully decoupled. The Repository (Phase 3) is
 * responsible for translating a TMDBMovieDetails/TMDBTVDetails into a
 * MediaEntry.
 */

export type TmdbMediaKind = "movie" | "tv";

// ---- Raw TMDB wire shapes -----------------------------------------------

export interface TMDBRawSearchItem {
	id: number;
	media_type: TmdbMediaKind | "person";
	title?: string; // present on movies
	name?: string; // present on tv
	release_date?: string; // movies, "YYYY-MM-DD"
	first_air_date?: string; // tv, "YYYY-MM-DD"
	poster_path: string | null;
	overview?: string;
	popularity?: number;
}

export interface TMDBSearchResponse {
	page: number;
	results: TMDBRawSearchItem[];
	total_pages: number;
	total_results: number;
}

export interface TMDBFindResponse {
	movie_results: TMDBRawSearchItem[];
	tv_results: TMDBRawSearchItem[];
}

export interface TMDBGenre {
	id: number;
	name: string;
}

export interface TMDBCrewMember {
	job: string;
	name: string;
}
export interface TMDBRawCastMember {
	id: number;
	name: string;
	character: string;
	order: number;
	profile_path: string | null;
}
export interface TMDBRawTVCastMember {
	id: number;
	name: string;
	roles: { character: string; episode_count: number }[];
	order: number;
	profile_path: string | null;
}
export interface TMDBRawVideo {
	key: string;
	site: string;
	type: string;
	official: boolean;
	published_at: string;
}
export interface TMDBRawSimilarItem {
	id: number; title?: string; name?: string; poster_path: string | null;
	release_date?: string; first_air_date?: string; overview?: string; vote_average?: number;
}
/** A page of titles: trending, now playing, upcoming, recommendations. */
export interface TMDBRawTitleList {
	results: TMDBRawSimilarItem[];
}
export interface TMDBLanguage { iso: string; displayName: string; }
export interface TMDBCastMember {
	tmdbPersonId: number;
	name: string;
	character: string;
	profilePath: string | null;
}
export interface TMDBSimilarTitle {
	tmdbId: number; mediaType: TmdbMediaKind; title: string; year: number | null;
	posterPath: string | null;
	/** ISO date; only set on lists fetched for the dashboard, never saved to notes. */
	releaseDate?: string;
}

export interface TMDBRawMovieDetails {
	id: number;
	title: string;
	release_date: string | null;
	overview: string;
	poster_path: string | null;
	backdrop_path: string | null;
	runtime: number | null;
	genres: TMDBGenre[];
	original_language: string;
	spoken_languages?: { iso_639_1: string; english_name: string }[];
	credits?: { crew: TMDBCrewMember[]; cast: TMDBRawCastMember[] };
	videos?: { results: TMDBRawVideo[] };
	recommendations?: { results: TMDBRawSimilarItem[] };
}

export interface TMDBRawTVDetails {
	id: number;
	name: string;
	first_air_date: string | null;
	overview: string;
	poster_path: string | null;
	backdrop_path: string | null;
	number_of_seasons: number | null;
	number_of_episodes: number | null;
	episode_run_time?: number[];
	last_episode_to_air?: { runtime: number | null } | null;
	genres: TMDBGenre[];
	created_by: { id: number; name: string }[];
	original_language: string;
	languages?: string[];
	aggregate_credits?: { cast: TMDBRawTVCastMember[] };
	videos?: { results: TMDBRawVideo[] };
	recommendations?: { results: TMDBRawSimilarItem[] };
}

// ---- Normalized, app-facing shapes ---------------------------------------

export interface TMDBSearchResult {
	tmdbId: number;
	mediaType: TmdbMediaKind;
	title: string;
	year: number | null;
	posterPath: string | null;
	overview: string;
	popularity: number;
}

export interface TMDBMovieDetails {
	tmdbId: number;
	mediaType: "movie";
	title: string;
	year: number | null;
	overview: string;
	posterPath: string | null;
	backdropPath: string | null;
	genres: string[];
	runtime: number | null;
	director: string | null;
	cast: TMDBCastMember[];
	originalLanguage: TMDBLanguage | null;
	trailerKey: string | null;
	similar: TMDBSimilarTitle[];
}

export interface TMDBTVDetails {
	tmdbId: number;
	mediaType: "tv";
	title: string;
	year: number | null;
	overview: string;
	posterPath: string | null;
	backdropPath: string | null;
	genres: string[];
	numberOfSeasons: number | null;
	numberOfEpisodes: number | null;
	/** Typical episode length in minutes. */
	episodeRuntime: number | null;
	creators: string[];
	cast: TMDBCastMember[];
	originalLanguage: TMDBLanguage | null;
	trailerKey: string | null;
	similar: TMDBSimilarTitle[];
}

export type TMDBDetails = TMDBMovieDetails | TMDBTVDetails;
