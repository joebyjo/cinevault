import type { TMDBDetails } from "../api/tmdb-types";
import type { MediaEntry, MediaType } from "./models";

export type MetadataProviderId = "tmdb" | (string & {});
export type ProviderPayload = TMDBDetails;

export interface MetadataField<TValue = unknown> {
	id: string;
	label: string;
	provider: MetadataProviderId;
	frontmatterKeys: string[];
	appliesTo?: MediaType[];
	extract(payload: ProviderPayload, entry: MediaEntry): TValue | undefined;
	toFrontmatter(value: TValue): Record<string, unknown>;
	equals?(a: TValue | undefined, b: TValue | undefined): boolean;
	read(entry: MediaEntry): TValue | undefined;
}

export const METADATA_DENY_LIST = new Set([
	"tmdb_id", "media_type", "status", "rating", "rating_scale", "watched_date",
	"watch_count", "date_added", "schema_version", "review", "watch_log",
]);

export function structuralEqual(a: unknown, b: unknown): boolean {
	return JSON.stringify(a) === JSON.stringify(b);
}

function field<T>(definition: MetadataField<T>): MetadataField<T> {
	if (definition.frontmatterKeys.some((key) => METADATA_DENY_LIST.has(key))) {
		throw new Error(`Metadata field "${definition.id}" claims a user-owned frontmatter key.`);
	}
	return definition;
}

const common: MetadataField[] = [
	field({ id: "title", label: "Title", provider: "tmdb", frontmatterKeys: ["title"], extract: (p) => p.title, toFrontmatter: (v) => ({ title: v }), read: (e) => e.title }),
	field({ id: "year", label: "Year", provider: "tmdb", frontmatterKeys: ["year"], extract: (p) => p.year, toFrontmatter: (v) => ({ year: v }), read: (e) => e.year }),
	field({ id: "posterPath", label: "Poster", provider: "tmdb", frontmatterKeys: ["poster_path"], extract: (p) => p.posterPath, toFrontmatter: (v) => ({ poster_path: v }), read: (e) => e.posterPath }),
	field({ id: "backdropPath", label: "Backdrop", provider: "tmdb", frontmatterKeys: ["backdrop_path"], extract: (p) => p.backdropPath, toFrontmatter: (v) => ({ backdrop_path: v }), read: (e) => e.backdropPath }),
	field({ id: "genres", label: "Genres", provider: "tmdb", frontmatterKeys: ["genres"], extract: (p) => Array.isArray(p.genres) ? p.genres : undefined, toFrontmatter: (v) => ({ genres: v }), read: (e) => e.genres }),
	field({ id: "overview", label: "Overview", provider: "tmdb", frontmatterKeys: ["overview"], extract: (p) => p.overview, toFrontmatter: (v) => ({ overview: v }), read: (e) => e.overview }),
	field({ id: "cast", label: "Cast", provider: "tmdb", frontmatterKeys: ["cast"], extract: (p) => Array.isArray(p.cast) ? p.cast : undefined, toFrontmatter: (v) => ({ cast: (v as MediaEntry["cast"] ?? []).map((m) => ({ tmdb_person_id: m.tmdbPersonId, name: m.name, character: m.character, profile_path: m.profilePath })) }), read: (e) => e.cast }),
	field({ id: "originalLanguage", label: "Original language", provider: "tmdb", frontmatterKeys: ["original_language", "original_language_name"], extract: (p) => p.originalLanguage, toFrontmatter: (v) => ({ original_language: v?.iso ?? null, original_language_name: v?.displayName ?? null }), read: (e) => e.originalLanguage }),
	field({ id: "trailerKey", label: "Trailer", provider: "tmdb", frontmatterKeys: ["trailer_key"], extract: (p) => p.trailerKey, toFrontmatter: (v) => ({ trailer_key: v }), read: (e) => e.trailerKey }),
	field({ id: "similar", label: "Similar titles", provider: "tmdb", frontmatterKeys: ["similar"], extract: (p) => Array.isArray(p.similar) ? p.similar : undefined, toFrontmatter: (v) => ({ similar: (v as MediaEntry["similar"] ?? []).map((s) => ({ tmdb_id: s.tmdbId, media_type: s.mediaType, title: s.title, year: s.year, poster_path: s.posterPath })) }), read: (e) => e.similar }),
];

export const METADATA_FIELDS: readonly MetadataField[] = [
	...common,
	field({ id: "runtime", label: "Runtime", provider: "tmdb", frontmatterKeys: ["runtime"], appliesTo: ["movie"], extract: (p) => p.mediaType === "movie" ? p.runtime : undefined, toFrontmatter: (v) => ({ runtime: v }), read: (e) => e.runtime }),
	field({ id: "director", label: "Director", provider: "tmdb", frontmatterKeys: ["director"], appliesTo: ["movie"], extract: (p) => p.mediaType === "movie" ? p.director : undefined, toFrontmatter: (v) => ({ director: v }), read: (e) => e.director }),
	field({ id: "numberOfSeasons", label: "Seasons", provider: "tmdb", frontmatterKeys: ["number_of_seasons"], appliesTo: ["tv"], extract: (p) => p.mediaType === "tv" ? p.numberOfSeasons : undefined, toFrontmatter: (v) => ({ number_of_seasons: v }), read: (e) => e.numberOfSeasons }),
	field({ id: "numberOfEpisodes", label: "Episodes", provider: "tmdb", frontmatterKeys: ["number_of_episodes"], appliesTo: ["tv"], extract: (p) => p.mediaType === "tv" ? p.numberOfEpisodes : undefined, toFrontmatter: (v) => ({ number_of_episodes: v }), read: (e) => e.numberOfEpisodes }),
	field({ id: "episodeRuntime", label: "Episode length", provider: "tmdb", frontmatterKeys: ["episode_runtime"], appliesTo: ["tv"], extract: (p) => p.mediaType === "tv" ? p.episodeRuntime : undefined, toFrontmatter: (v) => ({ episode_runtime: v }), read: (e) => e.episodeRuntime }),
	field({ id: "creators", label: "Creators", provider: "tmdb", frontmatterKeys: ["creators"], appliesTo: ["tv"], extract: (p) => p.mediaType === "tv" ? p.creators : undefined, toFrontmatter: (v) => ({ creators: v }), read: (e) => e.creators }),
];

export function assertMetadataCompleteness(): void {
	const registered = new Set(METADATA_FIELDS.map((f) => f.id));
	for (const key of ["title", "year", "posterPath", "backdropPath", "genres", "overview", "runtime", "numberOfSeasons", "numberOfEpisodes", "episodeRuntime", "director", "creators", "cast", "originalLanguage", "trailerKey", "similar"]) {
		if (!registered.has(key)) throw new Error(`TMDB field "${key}" is not registered.`);
	}
}

export type MetadataPatch = Record<string, unknown>;

/** One field's pending change: values for display, plus the frontmatter patch that applies it. */
export interface FieldChange {
	fieldId: string;
	label: string;
	before: unknown;
	after: unknown;
	patch: MetadataPatch;
}

export function diffMetadata(fields: readonly MetadataField[], entry: MediaEntry, payload: ProviderPayload, missingDataPolicy: "keep" | "clear" = "keep"): { patch: MetadataPatch; changed: string[]; changes: FieldChange[] } {
	const patch: MetadataPatch = {};
	const changed: string[] = [];
	const changes: FieldChange[] = [];
	for (const descriptor of fields) {
		if (descriptor.appliesTo && !descriptor.appliesTo.includes(entry.mediaType)) continue;
		let next: unknown;
		try { next = descriptor.extract(payload, entry); } catch { continue; }
		const previous = descriptor.read(entry);
		if (next === undefined && missingDataPolicy === "keep") continue;
		const equal = descriptor.equals ?? structuralEqual;
		if (!equal(previous, next)) {
			const fieldPatch = descriptor.toFrontmatter(next);
			Object.assign(patch, fieldPatch);
			changed.push(descriptor.id);
			changes.push({ fieldId: descriptor.id, label: descriptor.label, before: previous, after: next, patch: fieldPatch });
		}
	}
	return { patch, changed, changes };
}
