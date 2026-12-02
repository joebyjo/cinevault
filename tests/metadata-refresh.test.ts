import { describe, expect, it, vi } from "vitest";
import { TmdbAuthError } from "../src/api/tmdb-client";
import { MetadataRefreshService } from "../src/data/metadata-refresh-service";
import { MetadataFieldRegistry } from "../src/data/metadata-provider";
import { METADATA_FIELDS } from "../src/data/metadata";

describe("refreshAll auth failure", () => {
	it("stops sibling workers from writing and rethrows", async () => {
		const entries = Array.from({ length: 8 }, (_, i) => ({ id: `e${i}`, title: `T${i}`, tmdbId: i + 1, mediaType: "movie", overview: "old" }));
		const applyMetadataPatch = vi.fn();
		const repo = { getAll: () => entries, getById: () => undefined, applyMetadataPatch };
		const registry = new MetadataFieldRegistry();
		registry.registerAll(METADATA_FIELDS);
		const provider = {
			id: "tmdb" as const,
			isConfigured: () => true,
			fetch: async (entry: { tmdbId: number }) => {
				if (entry.tmdbId === 1) throw new TmdbAuthError();
				await new Promise((r) => setTimeout(r, 10)); // siblings finish after the auth failure
				return { overview: "new" };
			},
		};
		const service = new MetadataRefreshService(repo as never, registry, [provider as never]);
		await expect(service.refreshAll()).rejects.toBeInstanceOf(TmdbAuthError);
		await new Promise((r) => setTimeout(r, 50)); // let in-flight siblings settle
		expect(applyMetadataPatch).not.toHaveBeenCalled();
	});
});

describe("review flow", () => {
	it("dry run plans changes without writing; applyPlanned writes only the selection", async () => {
		const entries = [{ id: "e1", title: "T1", tmdbId: 1, mediaType: "movie", overview: "old", genres: ["Drama"] }];
		const applyMetadataPatch = vi.fn();
		const repo = { getAll: () => entries, getById: () => undefined, applyMetadataPatch };
		const registry = new MetadataFieldRegistry();
		registry.registerAll(METADATA_FIELDS);
		const provider = { id: "tmdb" as const, isConfigured: () => true, fetch: async () => ({ overview: "new", genres: ["Drama", "Crime"] }) };
		const service = new MetadataRefreshService(repo as never, registry, [provider as never]);

		const report = await service.refreshAll({ dryRun: true });
		expect(applyMetadataPatch).not.toHaveBeenCalled();
		expect(report.planned).toHaveLength(1);
		const changes = report.planned[0].changes;
		expect(changes.map((c) => c.fieldId).sort()).toEqual(["genres", "overview"]);

		await service.applyPlanned("e1", changes.filter((c) => c.fieldId === "genres"));
		expect(applyMetadataPatch).toHaveBeenCalledWith("e1", { genres: ["Drama", "Crime"] });
	});
});
