import type { MediaType } from "./models";

/**
 * A derived, in-memory map from `${mediaType}-${tmdbId}` to a note's vault
 * path. Used only for fast "is this already in my library" checks — never
 * a source of truth for personal data. Rebuilt from scratch on every
 * plugin load via LibraryRepository.loadAll(), so there is nothing to
 * persist and nothing that can go stale between sessions.
 */
export class IndexCache {
	private readonly pathByKey = new Map<string, string>();

	static keyFor(mediaType: MediaType, tmdbId: number): string {
		return `${mediaType}-${tmdbId}`;
	}

	has(mediaType: MediaType, tmdbId: number): boolean {
		return this.pathByKey.has(IndexCache.keyFor(mediaType, tmdbId));
	}

	getPath(mediaType: MediaType, tmdbId: number): string | null {
		return this.pathByKey.get(IndexCache.keyFor(mediaType, tmdbId)) ?? null;
	}

	set(mediaType: MediaType, tmdbId: number, filePath: string): void {
		this.pathByKey.set(IndexCache.keyFor(mediaType, tmdbId), filePath);
	}

	delete(mediaType: MediaType, tmdbId: number): void {
		this.pathByKey.delete(IndexCache.keyFor(mediaType, tmdbId));
	}

	/** Wipes and repopulates the index from a freshly-loaded set of entries. */
	rebuildFrom(entries: { mediaType: MediaType; tmdbId: number; filePath: string }[]): void {
		this.pathByKey.clear();
		for (const entry of entries) {
			this.set(entry.mediaType, entry.tmdbId, entry.filePath);
		}
	}

	size(): number {
		return this.pathByKey.size;
	}
}
