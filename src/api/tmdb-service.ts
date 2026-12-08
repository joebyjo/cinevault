import { languageName } from "../data/language";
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
	TMDBRawTitleList,
	TMDBRawTVDetails,
	TMDBSearchResult,
	TMDBCastMember,
	TMDBRawCastMember,
	TMDBRawTVCastMember,
	TMDBLanguage,
	TMDBSimilarTitle,
	TMDBTVDetails,
	TmdbMediaKind,
} from "./tmdb-types";

const SEARCH_DEBOUNCE_MS = 300;
const DETAILS_CACHE_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 1 week
const LIST_CACHE_TTL_MS = 1000 * 60 * 60 * 6; // trending and cinema lists change daily at most

/** The dashboard's lists of titles. */
export type TmdbTitleList =
	| { kind: "trending"; mediaType: TmdbMediaKind }
	| { kind: "now-playing" | "upcoming"; region: string }
	| { kind: "recommendations"; mediaType: TmdbMediaKind; tmdbId: number };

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
	private readonly listCache = new Map<string, { fetchedAt: number; titles: TMDBSimilarTitle[] }>();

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
	async getDetails(
		tmdbId: number,
		mediaType: TmdbMediaKind,
		options: { force?: boolean; signal?: AbortSignal } | boolean = {}
	): Promise<TMDBDetails> {
		const requestOptions = typeof options === "boolean" ? { force: options } : options;
		if (requestOptions.signal?.aborted) throw requestOptions.signal.reason ?? new DOMException("Aborted", "AbortError");
		const cacheKey = `${mediaType}-${tmdbId}`;
		const cached = this.detailsCache.get(cacheKey);
		if (!requestOptions.force && cached && Date.now() - cached.fetchedAt < DETAILS_CACHE_TTL_MS) {
			return cached.details;
		}

		const details: TMDBDetails =
			mediaType === "movie"
				? normalizeMovieDetails(await this.client.getMovieDetails(tmdbId))
				: normalizeTvDetails(await this.client.getTvDetails(tmdbId));

		if (requestOptions.signal?.aborted) throw requestOptions.signal.reason ?? new DOMException("Aborted", "AbortError");
		this.detailsCache.set(cacheKey, { fetchedAt: Date.now(), details });
		return details;
	}

	/** A list already fetched in the last 6 hours, so views can draw it without a loading flash. */
	peekList(list: TmdbTitleList): TMDBSimilarTitle[] | undefined {
		const cached = this.listCache.get(JSON.stringify(list));
		return cached && Date.now() - cached.fetchedAt < LIST_CACHE_TTL_MS ? cached.titles : undefined;
	}

	/** Fetches (and caches for 6 hours) one of the dashboard's lists. */
	async getList(list: TmdbTitleList): Promise<TMDBSimilarTitle[]> {
		const cached = this.peekList(list);
		if (cached) return cached;
		let raw: TMDBRawTitleList;
		let mediaType: TmdbMediaKind = "movie";
		if (list.kind === "trending") {
			raw = await this.client.getTrending(list.mediaType);
			mediaType = list.mediaType;
		} else if (list.kind === "recommendations") {
			raw = await this.client.getRecommendations(list.mediaType, list.tmdbId);
			mediaType = list.mediaType;
		} else {
			raw = list.kind === "now-playing" ? await this.client.getNowPlaying(list.region) : await this.client.getUpcoming(list.region);
		}
		const titles = normalizeTitles(raw.results, mediaType);
		this.listCache.set(JSON.stringify(list), { fetchedAt: Date.now(), titles });
		return titles;
	}

	/** Resolves an IMDb ID through TMDB's external-ID endpoint. */
	async findByImdbId(imdbId: string): Promise<TMDBSearchResult | null> {
		const response = await this.client.findByExternalId(imdbId, "imdb_id");
		const item = response.movie_results[0] ?? response.tv_results[0];
		if (!item || !isMovieOrTv(item)) return null;
		return normalizeSearchItem(item);
	}

	/** Used by the Settings tab's "Test connection" button. */
	async testApiKey(): Promise<{ ok: true } | { ok: false; message: string }> {
		try {
			await this.client.verifyApiKey();
			return { ok: true };
		} catch (err) {
			console.error("CineVault: TMDB key check failed.", err);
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
		cast: normalizeMovieCast(raw.credits?.cast),
		originalLanguage: normalizeMovieLanguage(raw),
		trailerKey: normalizeTrailer(raw.videos?.results),
		similar: normalizeSimilar(raw.recommendations?.results, "movie"),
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
		episodeRuntime: normalizeEpisodeRuntime(raw),
		creators: raw.created_by.map((c) => c.name),
		cast: normalizeTvCast(raw.aggregate_credits?.cast),
		originalLanguage: normalizeTvLanguage(raw),
		trailerKey: normalizeTrailer(raw.videos?.results),
		similar: normalizeSimilar(raw.recommendations?.results, "tv"),
	};
}

// TMDB has stopped filling episode_run_time for many newer shows; the latest episode's length is the fallback.
function normalizeEpisodeRuntime(raw: TMDBRawTVDetails): number | null {
	const times = (raw.episode_run_time ?? []).filter((t) => t > 0);
	if (times.length) return Math.round(times.reduce((a, b) => a + b, 0) / times.length);
	return raw.last_episode_to_air?.runtime || null;
}

function normalizeMovieCast(cast: TMDBRawCastMember[] | undefined): TMDBCastMember[] {
	return (cast ?? []).slice().sort((a, b) => a.order - b.order).slice(0, 5).map((c) => ({
		tmdbPersonId: c.id, name: c.name, character: c.character, profilePath: c.profile_path,
	}));
}
function normalizeTvCast(cast: TMDBRawTVCastMember[] | undefined): TMDBCastMember[] {
	return (cast ?? []).slice().sort((a, b) => a.order - b.order).slice(0, 5).map((c) => ({
		tmdbPersonId: c.id, name: c.name, character: c.roles[0]?.character ?? "", profilePath: c.profile_path,
	}));
}
function normalizeTrailer(videos: import("./tmdb-types").TMDBRawVideo[] | undefined): string | null {
	const candidates = (videos ?? []).filter((v) => v.site === "YouTube" && v.key);
	const newest = (items: typeof candidates) => items.slice().sort((a, b) => b.published_at.localeCompare(a.published_at))[0]?.key ?? null;
	return newest(candidates.filter((v) => v.official && v.type === "Trailer"))
		?? newest(candidates.filter((v) => !v.official && v.type === "Trailer"))
		?? newest(candidates.filter((v) => v.type === "Teaser"));
}
/** The 3 recommendations saved in each note. */
function normalizeSimilar(items: import("./tmdb-types").TMDBRawSimilarItem[] | undefined, mediaType: TmdbMediaKind): TMDBSimilarTitle[] {
	return normalizeTitles((items ?? []).slice(0, 3), mediaType).map(({ releaseDate: _, ...title }) => title);
}

function normalizeTitles(items: import("./tmdb-types").TMDBRawSimilarItem[], mediaType: TmdbMediaKind): TMDBSimilarTitle[] {
	return items.map((item) => {
		const releaseDate = item.release_date || item.first_air_date || undefined;
		return {
			tmdbId: item.id, mediaType, title: item.title ?? item.name ?? "Untitled",
			year: yearFromDateString(releaseDate),
			posterPath: item.poster_path,
			...(releaseDate ? { releaseDate } : {}),
		};
	});
}

function normalizeMovieLanguage(raw: TMDBRawMovieDetails): TMDBLanguage | null {
	if (!raw.original_language) return null;
	return { iso: raw.original_language, displayName: languageName(raw.original_language) };
}
function normalizeTvLanguage(raw: TMDBRawTVDetails): TMDBLanguage | null {
	if (!raw.original_language) return null;
	return { iso: raw.original_language, displayName: languageName(raw.original_language) };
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
