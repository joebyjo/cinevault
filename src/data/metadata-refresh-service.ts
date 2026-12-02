import { TmdbAuthError, TmdbMissingKeyError, TmdbNotFoundError, TmdbRateLimitError } from "../api/tmdb-client";
import { diffMetadata, type FieldChange, type MetadataPatch } from "./metadata";
import type { MetadataFieldRegistry, MetadataProvider } from "./metadata-provider";
import type { LibraryRepository } from "./library-repository";
import type { MediaEntry } from "./models";

export interface RefreshOptions {
	fields?: string[];
	providers?: string[];
	force?: boolean;
	dryRun?: boolean;
	missingDataPolicy?: "keep" | "clear";
	signal?: AbortSignal;
	onProgress?: (progress: RefreshProgress) => void;
}
export interface RefreshProgress { current: number; total: number; entryId: string; title: string; }
export interface EntryRefreshResult { entryId: string; changed: boolean; changedFields: string[]; changes?: FieldChange[]; error?: string; notFound?: boolean; skipped?: string; }
/** A title's pending changes, collected by a dry run for review. */
export interface PlannedEntryChanges { entryId: string; title: string; changes: FieldChange[]; }
export interface RefreshReport {
	total: number; refreshed: number; unchanged: number; skipped: number; failed: number; notFound: number;
	cancelled: boolean; dryRun: boolean; perField: Record<string, number>;
	failures: { entryId: string; title: string; reason: string }[];
	/** Filled on dry runs: every title that would change, in library order. */
	planned: PlannedEntryChanges[];
}

const CONCURRENCY = 4;
const MAX_RETRIES = 3;

export class MetadataRefreshService {
	constructor(private readonly repository: LibraryRepository, private readonly fields: MetadataFieldRegistry, private readonly providers: readonly MetadataProvider[]) {}

	/** Example: await plugin.metadataRefresh.refreshEntry(id, { fields: ["cast"] }); */
	async refreshEntry(entryId: string, options: RefreshOptions = {}): Promise<EntryRefreshResult> {
		const entry = this.repository.getById(entryId);
		if (!entry) return { entryId, changed: false, changedFields: [], skipped: "entry not found" };
		return this.processEntry(entry, options, 0, 1);
	}

	async refreshAll(options: RefreshOptions = {}): Promise<RefreshReport> {
		const entries = this.repository.getAll();
		const report: RefreshReport = { total: entries.length, refreshed: 0, unchanged: 0, skipped: 0, failed: 0, notFound: 0, cancelled: false, dryRun: options.dryRun ?? false, perField: {}, failures: [], planned: [] };
		let cursor = 0; let completed = 0;
		// An auth failure aborts this internal signal so sibling workers stop fetching and never write.
		const internal = new AbortController();
		const onExternalAbort = () => internal.abort();
		options.signal?.addEventListener("abort", onExternalAbort);
		let fatal: unknown = null;
		const runOptions = { ...options, signal: internal.signal };
		const worker = async () => {
			while (true) {
				if (fatal) return;
				if (internal.signal.aborted) { report.cancelled = true; return; }
				const entry = entries[cursor++]; if (!entry) return;
				try {
					const result = await this.processEntry(entry, runOptions, completed, entries.length);
					if (result.skipped) report.skipped++; else if (result.notFound) report.notFound++; else if (result.error) { report.failed++; report.failures.push({ entryId: entry.id, title: entry.title, reason: result.error }); } else if (result.changed) { report.refreshed++; result.changedFields.forEach((id) => report.perField[id] = (report.perField[id] ?? 0) + 1); if (options.dryRun && result.changes) report.planned.push({ entryId: entry.id, title: entry.title, changes: result.changes }); } else report.unchanged++;
				} catch (error) {
					if (error instanceof TmdbAuthError || error instanceof TmdbMissingKeyError) { fatal ??= error; internal.abort(); return; }
					if (fatal) return;
					report.failed++; report.failures.push({ entryId: entry.id, title: entry.title, reason: error instanceof Error ? error.message : String(error) });
				} finally { completed++; options.onProgress?.({ current: completed, total: entries.length, entryId: entry.id, title: entry.title }); }
			}
		};
		try { await Promise.all(Array.from({ length: Math.min(CONCURRENCY, entries.length) }, worker)); }
		finally { options.signal?.removeEventListener("abort", onExternalAbort); }
		if (fatal) throw fatal;
		return report;
	}

	private async processEntry(entry: MediaEntry, options: RefreshOptions, _current: number, _total: number): Promise<EntryRefreshResult> {
		if (!Number.isFinite(entry.tmdbId) || (entry.mediaType !== "movie" && entry.mediaType !== "tv")) return { entryId: entry.id, changed: false, changedFields: [], skipped: "missing valid TMDB identity" };
		const provider = this.providers.find((candidate) => candidate.id === "tmdb" && (!options.providers || options.providers.includes(candidate.id)));
		if (!provider || !provider.isConfigured()) return { entryId: entry.id, changed: false, changedFields: [], skipped: "provider not configured" };
		let payload;
		try {
			for (let attempt = 0; ; attempt++) {
				try { payload = await provider.fetch(entry, { force: options.force ?? true, signal: options.signal }); break; }
				catch (error) { if (error instanceof TmdbRateLimitError && attempt < MAX_RETRIES) { await new Promise((resolve) => setTimeout(resolve, 250 * 2 ** attempt)); continue; } if (error instanceof TmdbNotFoundError) return { entryId: entry.id, changed: false, changedFields: [], notFound: true }; throw error; }
			}
		} catch (error) { if (error instanceof TmdbAuthError || error instanceof TmdbMissingKeyError) throw error; return { entryId: entry.id, changed: false, changedFields: [], error: error instanceof Error ? error.message : String(error) }; }
		const selected = this.fields.getAll().filter((field) => !options.fields || options.fields.includes(field.id));
		const { patch, changed, changes } = diffMetadata(selected, entry, payload!, options.missingDataPolicy ?? "keep");
		if (changed.length && !options.dryRun && !options.signal?.aborted) await this.repository.applyMetadataPatch(entry.id, patch as MetadataPatch);
		return { entryId: entry.id, changed: changed.length > 0, changedFields: changed, changes };
	}

	/** Writes reviewed changes exactly as previewed — no refetch. */
	async applyPlanned(entryId: string, changes: readonly FieldChange[]): Promise<void> {
		if (!changes.length) return;
		const patch: MetadataPatch = Object.assign({}, ...changes.map((c) => c.patch));
		await this.repository.applyMetadataPatch(entryId, patch);
	}
}

export function createTmdbMetadataProvider(service: { getDetails(id: number, type: "movie" | "tv", options?: { force?: boolean; signal?: AbortSignal }): Promise<import("../api/tmdb-types").TMDBDetails> }, configured: () => boolean): MetadataProvider {
	return { id: "tmdb", fetch: (entry, opts) => service.getDetails(entry.tmdbId, entry.mediaType, opts), isConfigured: configured };
}
