import { requestUrl } from "obsidian";
import type { TMDBFindResponse, TMDBRawMovieDetails, TMDBRawTitleList, TMDBRawTVDetails, TMDBSearchResponse, TmdbMediaKind } from "./tmdb-types";

const TMDB_API_BASE = "https://api.themoviedb.org/3";
const TMDB_IMAGE_BASE = "https://image.tmdb.org/t/p";

export type TmdbImageSize = "w92" | "w154" | "w185" | "w342" | "w500" | "w780" | "original";

export class TmdbApiError extends Error {
	constructor(message: string, public readonly status?: number) {
		super(message);
		this.name = "TmdbApiError";
	}
}

export class TmdbMissingKeyError extends TmdbApiError {
	constructor() {
		super("No TMDB API key is set.");
		this.name = "TmdbMissingKeyError";
	}
}

export class TmdbAuthError extends TmdbApiError {
	constructor() {
		super("TMDB rejected the API key.", 401);
		this.name = "TmdbAuthError";
	}
}

export class TmdbRateLimitError extends TmdbApiError {
	constructor() {
		super("TMDB is rate-limiting requests.", 429);
		this.name = "TmdbRateLimitError";
	}
}

export class TmdbNotFoundError extends TmdbApiError {
	constructor() {
		super("TMDB has no record of that title.", 404);
		this.name = "TmdbNotFoundError";
	}
}

export class TmdbNetworkError extends TmdbApiError {
	constructor(public readonly cause?: unknown) {
		super("Could not reach TMDB. Check your internet connection.");
		this.name = "TmdbNetworkError";
	}
}

/**
 * Thin wrapper around TMDB's v3 REST API. Knows nothing about Obsidian's
 * App, the vault, or any CineVault domain model — only TMDB's raw JSON
 * shapes (see tmdb-types.ts). Caching, debouncing, and normalized types
 * live one layer up, in TmdbService.
 *
 * All network calls go through Obsidian's requestUrl, never fetch — fetch
 * is subject to CORS restrictions in Obsidian's renderer, requestUrl is not
 * (docs.obsidian.md/Reference/TypeScript+API/requestUrl).
 */
export class TmdbClient {
	constructor(private readonly getApiKey: () => string) {}

	private async request<T>(path: string, params: Record<string, string> = {}): Promise<T> {
		const apiKey = this.getApiKey();
		if (!apiKey) {
			throw new TmdbMissingKeyError();
		}

		const query = new URLSearchParams(params);
		const queryString = query.toString();
		const url = `${TMDB_API_BASE}${path}${queryString ? `?${queryString}` : ""}`;

		let response;
		try {
			response = await requestUrl({
				url,
				method: "GET",
				headers: {
					Authorization: `Bearer ${apiKey}`,
					Accept: "application/json",
				},
				throw: false,
			});
		} catch (err) {
			throw new TmdbNetworkError(err);
		}

		if (response.status === 401) throw new TmdbAuthError();
		if (response.status === 404) throw new TmdbNotFoundError();
		if (response.status === 429) throw new TmdbRateLimitError();

		if (response.status < 200 || response.status >= 300) {
			let detail = "";
			try {
				const body = response.json;
				if (body?.status_message) detail = ` (${body.status_message})`;
			} catch {
				// Response body wasn't JSON — fall back to just the status code.
			}
			throw new TmdbApiError(
				`TMDB returned an unexpected error (status ${response.status})${detail}.`,
				response.status
			);
		}

		// On Obsidian's requestUrl, `.json` is a pre-parsed property (already
		// resolved), unlike fetch()'s response.json() which returns a Promise.
		return response.json as T;
	}

	searchMulti(query: string): Promise<TMDBSearchResponse> {
		return this.request<TMDBSearchResponse>("/search/multi", {
			query,
			include_adult: "false",
		});
	}

	getMovieDetails(tmdbId: number): Promise<TMDBRawMovieDetails> {
		return this.request<TMDBRawMovieDetails>(`/movie/${tmdbId}`, {
			append_to_response: "credits,videos,recommendations",
		});
	}

	getTvDetails(tmdbId: number): Promise<TMDBRawTVDetails> {
		return this.request<TMDBRawTVDetails>(`/tv/${tmdbId}`, {
			append_to_response: "aggregate_credits,videos,recommendations",
		});
	}

	findByExternalId(externalId: string, source: "imdb_id"): Promise<TMDBFindResponse> {
		return this.request<TMDBFindResponse>(`/find/${encodeURIComponent(externalId)}`, {
			external_source: source,
		});
	}

	getTrending(kind: TmdbMediaKind): Promise<TMDBRawTitleList> {
		return this.request<TMDBRawTitleList>(`/trending/${kind}/week`);
	}

	getNowPlaying(region: string): Promise<TMDBRawTitleList> {
		return this.request<TMDBRawTitleList>("/movie/now_playing", { region });
	}

	getUpcoming(region: string): Promise<TMDBRawTitleList> {
		return this.request<TMDBRawTitleList>("/movie/upcoming", { region });
	}

	getRecommendations(kind: TmdbMediaKind, tmdbId: number): Promise<TMDBRawTitleList> {
		return this.request<TMDBRawTitleList>(`/${kind}/${tmdbId}/recommendations`);
	}

	verifyApiKey(): Promise<void> {
		return this.request<unknown>("/authentication").then(() => undefined);
	}

	/** Builds a full poster/backdrop URL from a TMDB relative path, or null if there isn't one. */
	static imageUrl(path: string | null, size: TmdbImageSize = "w342"): string | null {
		if (!path) return null;
		return `${TMDB_IMAGE_BASE}/${size}${path}`;
	}
}
