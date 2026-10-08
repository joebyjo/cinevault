import type { MediaEntry, MediaType } from "./models";
import { METADATA_DENY_LIST, type MetadataField, type MetadataProviderId, type ProviderPayload } from "./metadata";

export interface MetadataProvider {
	id: MetadataProviderId;
	fetch(entry: MediaEntry, opts: { force: boolean; signal?: AbortSignal }): Promise<ProviderPayload>;
	isConfigured(): boolean;
}

/**
 * To add IMDb later, implement MetadataProvider (for example OmdbProvider),
 * register it here, then add an imdbRating MetadataField with provider "omdb".
 * The refresh engine groups selected fields by provider without pipeline changes.
 */
export class TmdbMetadataProvider implements MetadataProvider {
	readonly id = "tmdb" as const;
	constructor(
		private readonly service: { getDetails(id: number, type: MediaType, options?: { force?: boolean; signal?: AbortSignal }): Promise<ProviderPayload> },
		private readonly configured: () => boolean
	) {}
	fetch(entry: MediaEntry, opts: { force: boolean; signal?: AbortSignal }): Promise<ProviderPayload> {
		return this.service.getDetails(entry.tmdbId, entry.mediaType, opts);
	}
	isConfigured(): boolean { return this.configured(); }
}

export class MetadataFieldRegistry {
	private readonly fields = new Map<string, MetadataField>();
	register(field: MetadataField): void {
		if (field.frontmatterKeys.some((key) => METADATA_DENY_LIST.has(key))) {
			throw new Error(`Metadata field "${field.id}" claims a user-owned frontmatter key.`);
		}
		if (this.fields.has(field.id)) throw new Error(`Metadata field "${field.id}" is already registered.`);
		this.fields.set(field.id, field);
	}
	registerAll(fields: readonly MetadataField[]): void { fields.forEach((field) => this.register(field)); }
	getAll(): MetadataField[] { return [...this.fields.values()]; }
	get(id: string): MetadataField | undefined { return this.fields.get(id); }
}
