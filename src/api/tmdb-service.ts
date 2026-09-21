import {
	TmdbApiError,
	TmdbAuthError,
	TmdbClient,
	TmdbMissingKeyError,
	TmdbNetworkError,
	TmdbNotFoundError,
	TmdbRateLimitError,
} from "./tmdb-client";
import type {
	TMDBDetails,
	TMDBMovieDetails,
	TMDBRawMovieDetails,
	TMDBRawSearchItem,
	TMDBRawTVDetails,
	TMDBSearchResult,
	TMDBTVDetails,
	TmdbMediaKind,
} from "./tmdb-types";

const SEARCH_DEBOUNCE_MS = 300;
const DETAILS_CACHE_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 1 week

interface CachedDetails {
	fetchedAt: number;
	details: TMDBDetails;
}

/**
 * Sits between TmdbClient and the rest of the app. This — not TmdbClient
 * directly — is what the Repository (Phase 3) and UI (Phase 4+) should
 * call. Adds:
 *
 *  - debounced, race-safe search-as-you-type
 *  - an in-memory, TTL'd cache for detail lookups (so reopening a detail
 *    view you looked at five minutes ago doesn't re-hit the network)
 *  - normalization from TMDB's raw wire shapes into the app-facing types
 *  - consistent, friendly error messages
 */
export class TmdbService {
	private readonly client: TmdbClient;
	private readonly detailsCache = new Map<string, CachedDetails>();

	private searchDebounceTimer: number | null = null;
	// Bumped on every new search call; a resolving search whose sequence no
	// longer matches the latest one is stale and is dropped rather than
	// resolved, so a fast typist never sees results for an earlier keystroke
	// flash in after a later one.
	private searchSequence = 0;

	constructor(getApiKey: () => string) {
		this.client = new TmdbClient(getApiKey);
	}

	/** Cancels any pending debounced search. Call this when the search UI closes. */
	cancelPendingSearch(): void {
		if (this.searchDebounceTimer !== null) {
			window.clearTimeout(this.searchDebounceTimer);
			this.searchDebounceTimer = null;
		}
		this.searchSequence++;
	}

	/**
	 * Debounced multi-search across movies and TV (people are filtered out).
	 * Resolves to [] immediately for an empty/whitespace query. A call made
	 * before an earlier one's debounce window elapses supersedes it — the
	 * earlier call's promise is simply never settled, which is harmless for
	 * a UI that only cares about the latest result.
	 */
	search(query: string): Promise<TMDBSearchResult[]> {
		if (this.searchDebounceTimer !== null) {
			window.clearTimeout(this.searchDebounceTimer);
			this.searchDebounceTimer = null;
		}

		const trimmed = query.trim();
		if (!trimmed) {
			return Promise.resolve([]);
		}

		const mySequence = ++this.searchSequence;

		return new Promise((resolve, reject) => {
			this.searchDebounceTimer = window.setTimeout(async () => {
				this.searchDebounceTimer = null;
				try {
					const response = await this.client.searchMulti(trimmed);
					if (mySequence !== this.searchSequence) return; // superseded by a newer search

					const results = response.results
						.filter(isMovieOrTv)
						.map(normalizeSearchItem)
						.sort((a, b) => b.popularity - a.popularity)
						.slice(0, 20);
					resolve(results);
				} catch (err) {
					if (mySequence !== this.searchSequence) return;
					reject(err);
				}
			}, SEARCH_DEBOUNCE_MS);
		});
	}

	/** Fetches (and caches, for DETAILS_CACHE_TTL_MS) full details for one title. */
	async getDetails(tmdbId: number, mediaType: TmdbMediaKind): Promise<TMDBDetails> {
		const cacheKey = `${mediaType}-${tmdbId}`;
		const cached = this.detailsCache.get(cacheKey);
		if (cached && Date.now() - cached.fetchedAt < DETAILS_CACHE_TTL_MS) {
			return cached.details;
		}

		const details: TMDBDetails =
			mediaType === "movie"
				? normalizeMovieDetails(await this.client.getMovieDetails(tmdbId))
				: normalizeTvDetails(await this.client.getTvDetails(tmdbId));

		this.detailsCache.set(cacheKey, { fetchedAt: Date.now(), details });
		return details;
	}

	/** Resolves an IMDb ID through TMDB's external-ID endpoint. */
	async findByImdbId(imdbId: string): Promise<TMDBSearchResult[]> {
		const response = await this.client.findByExternalId(imdbId, "imdb_id");
		return [...response.movie_results, ...response.tv_results].map((item) => {
			const movie = item.media_type === "movie";
			return {
				tmdbId: item.id,
				mediaType: movie ? "movie" : "tv",
				title: (movie ? item.title : item.name) ?? "Untitled",
				year: yearFromDateString(movie ? item.release_date : item.first_air_date),
				posterPath: item.poster_path,
				overview: item.overview ?? "",
				popularity: item.popularity ?? 0,
			};
		});
	}

	/** Used by the Settings tab's "Test connection" button. */
	async testApiKey(): Promise<{ ok: true } | { ok: false; message: string }> {
		try {
			await this.client.verifyApiKey();
			return { ok: true };
		} catch (err) {
			console.log(err);
			return { ok: false, message: friendlyTmdbErrorMessage(err) };
		}
	}
}

function isMovieOrTv(item: TMDBRawSearchItem): item is TMDBRawSearchItem & { media_type: TmdbMediaKind } {
	return item.media_type === "movie" || item.media_type === "tv";
}

function normalizeSearchItem(item: TMDBRawSearchItem & { media_type: TmdbMediaKind }): TMDBSearchResult {
	const isMovie = item.media_type === "movie";
	return {
		tmdbId: item.id,
		mediaType: item.media_type,
		title: (isMovie ? item.title : item.name) ?? "Untitled",
		year: yearFromDateString(isMovie ? item.release_date : item.first_air_date),
		posterPath: item.poster_path,
		overview: item.overview ?? "",
		popularity: item.popularity ?? 0,
	};
}

function normalizeMovieDetails(raw: TMDBRawMovieDetails): TMDBMovieDetails {
	return {
		tmdbId: raw.id,
		mediaType: "movie",
		title: raw.title,
		year: yearFromDateString(raw.release_date),
		overview: raw.overview ?? "",
		posterPath: raw.poster_path,
		backdropPath: raw.backdrop_path,
		genres: raw.genres.map((g) => g.name),
		runtime: raw.runtime,
		director: raw.credits?.crew.find((c) => c.job === "Director")?.name ?? null,
	};
}

function normalizeTvDetails(raw: TMDBRawTVDetails): TMDBTVDetails {
	return {
		tmdbId: raw.id,
		mediaType: "tv",
		title: raw.name,
		year: yearFromDateString(raw.first_air_date),
		overview: raw.overview ?? "",
		posterPath: raw.poster_path,
		backdropPath: raw.backdrop_path,
		genres: raw.genres.map((g) => g.name),
		numberOfSeasons: raw.number_of_seasons,
		numberOfEpisodes: raw.number_of_episodes,
		creators: raw.created_by.map((c) => c.name),
	};
}

function yearFromDateString(dateStr: string | null | undefined): number | null {
	if (!dateStr) return null;
	const year = parseInt(dateStr.slice(0, 4), 10);
	return Number.isFinite(year) ? year : null;
}

/** Turns any error from this module into a short, user-facing message. */
export function friendlyTmdbErrorMessage(err: unknown): string {
	if (err instanceof TmdbMissingKeyError) return "Set a TMDB API key in CineVault settings first.";
	if (err instanceof TmdbAuthError) return "TMDB rejected your API key. Double-check it in CineVault settings.";
	if (err instanceof TmdbRateLimitError) return "TMDB is rate-limiting requests right now. Try again shortly.";
	if (err instanceof TmdbNetworkError) return "Couldn't reach TMDB. Check your internet connection.";
	if (err instanceof TmdbNotFoundError) return "TMDB has no record of that title.";
	if (err instanceof TmdbApiError) return err.message;
	return "Something unexpected went wrong talking to TMDB.";
}
