import { App, getFrontMatterInfo, normalizePath, TFile, TFolder } from "obsidian";
import { DEFAULT_MAX_RATING, isValidRating, LibraryMigrationReport, MediaEntry, MediaType, WatchEntry, WatchStatus } from "./models";
import type { TMDBCastMember, TMDBSimilarTitle } from "../api/tmdb-types";
import type { CineVaultSettings } from "../settings/settings";
import type { MetadataPatch } from "./metadata";
import { formatWatchLine, parseWatchLog } from "./watch-history";

const SCHEMA_VERSION = 1;

/** Everything needed to write a brand-new note, before it has a filePath. */
export type MediaEntryDraft = Omit<MediaEntry, "filePath">;

const ILLEGAL_PATH_CHARS = /[\\/:*?"<>|]/g;

/**
 * Sanitizes a single path segment (a folder name, not a full path) —
 * strips filesystem-illegal characters and trims whitespace, falling back
 * to `fallback` if nothing usable is left. Used for the configurable
 * Movies/TV Shows folder names. Deliberately separate from the private
 * title-sanitizing logic below, which has different needs (no fallback,
 * always paired with a year) and shouldn't be touched by this change.
 */
export function sanitizePathSegment(name: string, fallback: string): string {
	const cleaned = name.replace(ILLEGAL_PATH_CHARS, "").trim();
	return cleaned || fallback;
}

const REVIEW_START = "<!-- cinevault:review:start -->";
const REVIEW_END = "<!-- cinevault:review:end -->";
const WATCHLOG_START = "<!-- cinevault:watchlog:start -->";
const WATCHLOG_END = "<!-- cinevault:watchlog:end -->";

/**
 * The only code in CineVault that creates, reads, updates, or deletes the
 * Markdown notes backing the library. Everything else — the Repository,
 * eventually the UI — goes through here rather than touching TFile or
 * frontmatter directly.
 *
 * Frontmatter mutations use FileManager.processFrontMatter (the API
 * Obsidian's own plugin guidelines call for, rather than hand-writing
 * YAML on an existing file — see docs.obsidian.md/Plugins/Releasing/
 * Plugin+guidelines#Prefer+FileManager.processFrontMatter). New notes are
 * the one exception: they're written as a single complete string via
 * Vault.create(), because processFrontMatter has a documented quirk where
 * calling it on a file with *no* existing frontmatter block can fail to
 * add the surrounding "---" delimiters. Writing the whole file ourselves
 * at creation time sidesteps that entirely.
 *
 * Body edits (review text, watch log) go through Vault.process(), which
 * atomically reads-modifies-writes — preferred over read()+modify() to
 * avoid clobbering a concurrent change.
 */
export class VaultStore {
	constructor(private readonly app: App, private readonly getSettings: () => CineVaultSettings) {}

	// ---- folder / path helpers -------------------------------------------

	private folderForMediaType(mediaType: MediaType): string {
		const { libraryRootFolder, organizeSubfolders, moviesFolderName, tvShowsFolderName } = this.getSettings();
		if (!organizeSubfolders) return libraryRootFolder;

		// Sanitized defensively here too (not just at the settings-input
		// level in SettingsTab) in case data.json ever holds something
		// invalid — e.g. hand-edited, or from a future settings-format
		// change. Existing notes are never moved by this; it only affects
		// where the *next* new note of this type is created.
		const configured = mediaType === "movie" ? moviesFolderName : tvShowsFolderName;
		const fallback = mediaType === "movie" ? "Movies" : "TV Shows";
		const folderName = sanitizePathSegment(configured, fallback);

		return normalizePath(`${libraryRootFolder}/${folderName}`);
	}

	private async ensureFolder(path: string): Promise<void> {
		const segments = path.split("/").filter(Boolean);
		let current = "";
		for (const segment of segments) {
			current = current ? `${current}/${segment}` : segment;
			const existing = this.app.vault.getAbstractFileByPath(current);
			if (!existing) {
				await this.app.vault.createFolder(current);
			} else if (!(existing instanceof TFolder)) {
				throw new Error(`CineVault: "${current}" exists in the vault but is not a folder.`);
			}
		}
	}

	private sanitizeForFilename(title: string): string {
		// Strip characters that are illegal (or awkward) in filenames across
		// Windows/macOS/Linux: \ / : * ? " < > |
		return title.replace(/[\\/:*?"<>|]/g, "").trim();
	}

	private pathExists(path: string): boolean {
		return this.app.vault.getAbstractFileByPath(path) !== null;
	}

	private uniquePath(folder: string, title: string, year: number | null, tmdbId: number): string {
		const base = year ? `${this.sanitizeForFilename(title)} (${year})` : this.sanitizeForFilename(title);

		let candidate = `${folder}/${base}.md`;
		if (!this.pathExists(candidate)) return candidate;

		candidate = `${folder}/${base} [tmdb-${tmdbId}].md`;
		if (!this.pathExists(candidate)) return candidate;

		// Extremely unlikely fallback — even the tmdb-id-qualified name collides.
		let n = 2;
		while (this.pathExists(`${folder}/${base} [tmdb-${tmdbId}]-${n}.md`)) n++;
		return `${folder}/${base} [tmdb-${tmdbId}]-${n}.md`;
	}

	getFileByPath(path: string): TFile | null {
		const file = this.app.vault.getAbstractFileByPath(path);
		return file instanceof TFile ? file : null;
	}

	// ---- create -------------------------------------------------------------

	async createNote(draft: MediaEntryDraft): Promise<MediaEntry> {
		const folder = this.folderForMediaType(draft.mediaType);
		await this.ensureFolder(folder);

		const path = this.uniquePath(folder, draft.title, draft.year, draft.tmdbId);
		const watchLog = draft.watchHistory?.length ? draft.watchHistory.map(formatWatchLine).join("\n") : null;
		const content = serializeNoteContent(draft, watchLog);
		await this.app.vault.create(path, content);

		// Deliberately not reading the file back here. Obsidian's
		// metadataCache indexes a brand-new file asynchronously, so
		// getFileCache() immediately after Vault.create() can return stale
		// (or no) data even though the file itself was written correctly —
		// we already know exactly what we just wrote, so there's nothing to
		// gain from re-reading it and a real race to lose by doing so.
		return { ...draft, filePath: path };
	}

	// ---- read -----------------------------------------------------------

	/** Returns null if the file isn't a CineVault note (no/invalid frontmatter). */
	async readEntry(file: TFile): Promise<MediaEntry | null> {
		const frontmatter = this.app.metadataCache.getFileCache(file)?.frontmatter;
		if (!frontmatter) return null;

		const content = await this.app.vault.cachedRead(file);
		const body = content.slice(getFrontMatterInfo(content).contentStart);
		const review = extractMarkedSection(body, REVIEW_START, REVIEW_END);
		const entry = frontmatterToEntry(frontmatter, review, file.path);
		if (entry) entry.watchHistory = parseWatchLog(extractMarkedSection(body, WATCHLOG_START, WATCHLOG_END));
		return entry;
	}

	/** Scans the whole library folder. Files that can't be read as CineVault notes are skipped, not thrown. */
	async readAllEntries(): Promise<{ entries: MediaEntry[]; skipped: number }> {
		const { libraryRootFolder } = this.getSettings();
		const prefix = `${libraryRootFolder}/`;
		const candidateFiles = this.app.vault.getMarkdownFiles().filter((f) => f.path.startsWith(prefix));

		const entries: MediaEntry[] = [];
		let skipped = 0;

		for (const file of candidateFiles) {
			try {
				const entry = await this.readEntry(file);
				if (entry) {
					entries.push(entry);
				} else {
					skipped++;
				}

			} catch (err) {
				skipped++;
				console.error(`CineVault: could not read "${file.path}" as a library note.`, err);
			}
		}

		return { entries, skipped };
	}

	async migrateLibrary(onProgress?: (current: number, total: number, path: string) => void): Promise<LibraryMigrationReport> {
		const { libraryRootFolder } = this.getSettings();
		const files = this.app.vault.getMarkdownFiles().filter((f) => f.path.startsWith(`${libraryRootFolder}/`));
		const report: LibraryMigrationReport = { total: files.length, updated: 0, unchanged: 0, skipped: 0, failed: [] };
		for (let i = 0; i < files.length; i++) {
			const file = files[i];
			onProgress?.(i + 1, files.length, file.path);
			try {
				const fm = this.app.metadataCache.getFileCache(file)?.frontmatter;
				if (!fm || !isRecognizableFrontmatter(fm)) { report.skipped++; continue; }
				const changes = canonicalFrontmatterChanges(fm);
				const normalizedFrontmatter = { ...fm, ...changes };
				const content = await this.app.vault.cachedRead(file);
				const body = content.slice(getFrontMatterInfo(content).contentStart);
				const entry = frontmatterToEntry(
					normalizedFrontmatter,
					extractMarkedSection(body, REVIEW_START, REVIEW_END),
					file.path
				);
				if (!entry) { report.skipped++; continue; }
				const migratedContent = serializeNoteContent(
					entry,
					extractMarkedSection(body, WATCHLOG_START, WATCHLOG_END)
				);
				if (migratedContent === content) { report.unchanged++; continue; }
				await this.app.vault.process(file, () => migratedContent);
				report.updated++;
			} catch (err) {
				report.failed.push(file.path);
				console.error(`CineVault: failed to migrate "${file.path}".`, err);
			}
		}
		return report;
	}

	// ---- update -----------------------------------------------------------

	async updateFrontmatter(file: TFile, mutate: (fm: Record<string, unknown>) => void): Promise<void> {
		await this.app.fileManager.processFrontMatter(file, mutate);
	}

	/** Applies provider-owned fields only; unknown, identity, and user fields are ignored. */
	async updateMetadataFields(file: TFile, patch: MetadataPatch): Promise<void> {
		const allowed = new Set(["title", "year", "poster_path", "backdrop_path", "genres", "overview", "runtime", "number_of_seasons", "number_of_episodes", "episode_runtime", "director", "creators", "cast", "original_language", "original_language_name", "trailer_key", "similar"]);
		const safePatch = Object.fromEntries(Object.entries(patch).filter(([key]) => allowed.has(key)));
		if (!Object.keys(safePatch).length) return;
		await this.app.fileManager.processFrontMatter(file, (fm) => {
			for (const [key, value] of Object.entries(safePatch)) {
				fm[key] = value;
			}
		});
	}

	async updateReview(file: TFile, review: string): Promise<void> {
		await this.app.vault.process(file, (data) => {
			const info = getFrontMatterInfo(data);
			const before = data.slice(0, info.contentStart);
			const body = data.slice(info.contentStart);
			return before + replaceMarkedSection(body, REVIEW_START, REVIEW_END, "Review", review);
		});
	}

	async editWatchLog(file: TFile, edit: (lines: string[]) => string[]): Promise<WatchEntry[]> {
		let history: WatchEntry[] = [];
		await this.app.vault.process(file, (data) => {
			const info = getFrontMatterInfo(data);
			const before = data.slice(0, info.contentStart);
			const body = data.slice(info.contentStart);
			const existing = extractMarkedSection(body, WATCHLOG_START, WATCHLOG_END) ?? "";
			const updated = edit(existing ? existing.split("\n") : []).join("\n");
			history = parseWatchLog(updated);
			if (updated === existing) return data;
			return before + replaceMarkedSection(body, WATCHLOG_START, WATCHLOG_END, "Watch Log", updated);
		});
		return history;
	}

	// ---- delete -----------------------------------------------------------

	/** Uses FileManager.trashFile rather than Vault.delete, per Obsidian's plugin
	 * guidelines, so the note goes wherever the user's own trash preference says. */
	async deleteNote(file: TFile): Promise<void> {
		await this.app.fileManager.trashFile(file);
	}
}

// ---- section marker helpers (operate on body text, post-frontmatter) -----

function extractMarkedSection(body: string, startMarker: string, endMarker: string): string | null {
	const start = body.indexOf(startMarker);
	const end = body.indexOf(endMarker);
	if (start === -1 || end === -1 || end < start) return null;
	return body.slice(start + startMarker.length, end).trim();
}

function replaceMarkedSection(
	body: string,
	startMarker: string,
	endMarker: string,
	heading: string,
	newContent: string
): string {
	const startIdx = body.indexOf(startMarker);
	const endIdx = body.indexOf(endMarker);

	if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
		const before = body.slice(0, startIdx + startMarker.length);
		const after = body.slice(endIdx);
		return `${before}\n${newContent}\n${after}`;
	}

	// Markers don't exist yet on this note — append a fresh section.
	const trimmed = body.replace(/\s+$/, "");
	const block = `## ${heading}\n${startMarker}\n${newContent}\n${endMarker}\n`;
	return trimmed ? `${trimmed}\n\n${block}` : block;
}

// ---- frontmatter <-> MediaEntry -----------------------------------------

function frontmatterToEntry(fm: Record<string, unknown>, review: string | null, filePath: string): MediaEntry | null {
	const tmdbId = fm.tmdb_id;
	const mediaType = fm.media_type;
	const title = fm.title;

	// Core identity fields must be well-formed, or this isn't (or is no
	// longer) a valid CineVault note — skip it rather than guessing.
	if (typeof tmdbId !== "number" || (mediaType !== "movie" && mediaType !== "tv") || typeof title !== "string") {
		return null;
	}

	const rawRating = typeof fm.rating === "number" ? fm.rating : null;
	// Notes written before the maximum-rating setting existed have no
	// rating_scale field — 5 was the only value that was ever possible
	// then, so it's the correct (not a guess) historical default. This
	// interpretation happens only here, at read time; it's never written
	// back into the file just because we read it this way.
	const ratingScaleForValidation =
		typeof fm.rating_scale === "number" && fm.rating_scale > 0 ? fm.rating_scale : DEFAULT_MAX_RATING;
	const validRating = rawRating !== null && isValidRating(rawRating, ratingScaleForValidation) ? rawRating : null;

	const knownKeys = new Set([
		"tmdb_id", "media_type", "title", "year", "status", "rating", "rating_scale", "watched_date",
		"watch_count", "date_added", "poster_path", "backdrop_path", "genres", "overview", "runtime",
		"number_of_seasons", "number_of_episodes", "episode_runtime", "director", "creators", "schema_version",
		"cast", "original_language", "original_language_name", "trailer_key", "similar",
	]);
	const extraFrontmatter = Object.fromEntries(Object.entries(fm).filter(([key]) => !knownKeys.has(key)));
	return {
		id: `${mediaType}-${tmdbId}`,
		tmdbId,
		mediaType,
		title,
		year: typeof fm.year === "number" ? fm.year : null,
		status: fm.status === "watched" ? "watched" : ("watchlist" as WatchStatus),
		rating: validRating,
		ratingScale: validRating !== null ? ratingScaleForValidation : null,
		watchedDate: typeof fm.watched_date === "string" ? fm.watched_date : null,
		watchCount: typeof fm.watch_count === "number" ? fm.watch_count : 0,
		dateAdded: typeof fm.date_added === "string" ? fm.date_added : new Date().toISOString(),
		review: review || null,
		posterPath: typeof fm.poster_path === "string" ? fm.poster_path : null,
		backdropPath: typeof fm.backdrop_path === "string" ? fm.backdrop_path : null,
		genres: Array.isArray(fm.genres) ? fm.genres.filter((g): g is string => typeof g === "string") : [],
		overview: typeof fm.overview === "string" ? fm.overview : "",
		runtime: typeof fm.runtime === "number" ? fm.runtime : null,
		numberOfSeasons: typeof fm.number_of_seasons === "number" ? fm.number_of_seasons : undefined,
		numberOfEpisodes: typeof fm.number_of_episodes === "number" ? fm.number_of_episodes : undefined,
		episodeRuntime: typeof fm.episode_runtime === "number" ? fm.episode_runtime : undefined,
		director: typeof fm.director === "string" ? fm.director : undefined,
		creators: Array.isArray(fm.creators) ? fm.creators.filter((c): c is string => typeof c === "string") : undefined,
		cast: parseCast(fm.cast),
		originalLanguage:
			typeof fm.original_language === "string" && typeof fm.original_language_name === "string"
				? { iso: fm.original_language, displayName: fm.original_language_name }
				: null,
		trailerKey: typeof fm.trailer_key === "string" ? fm.trailer_key : null,
		similar: parseSimilar(fm.similar),
		filePath,
		extraFrontmatter,
	};
}

function isRecognizableFrontmatter(fm: Record<string, unknown>): boolean {
	const tmdbId = fm.tmdb_id ?? fm.tmdbId ?? fm.TMDB_ID ?? fm.tmdb;
	const rawMediaType = fm.media_type ?? fm.mediaType ?? fm.type;
	const title = fm.title ?? fm.name;
	if (typeof tmdbId !== "number" || !Number.isFinite(tmdbId) || typeof rawMediaType !== "string" || typeof title !== "string") {
		return false;
	}
	const mediaType = rawMediaType.trim().toLowerCase();
	return (mediaType === "movie" || mediaType === "tv" || mediaType === "series") && title.trim().length > 0;
}

function canonicalFrontmatterChanges(fm: Record<string, unknown>): Record<string, unknown> {
	const aliases: Record<string, string[]> = {
		tmdb_id: ["tmdb_id", "tmdbId", "TMDB_ID", "tmdb"],
		media_type: ["media_type", "mediaType", "type"],
		title: ["title", "name"],
		year: ["year", "release_year", "releaseYear"],
		status: ["status", "watch_status", "watchStatus"],
		rating: ["rating", "score"],
		rating_scale: ["rating_scale", "ratingScale"],
		watched_date: ["watched_date", "watchedDate", "watch_date"],
		watch_count: ["watch_count", "watchCount"],
		date_added: ["date_added", "dateAdded"],
		poster_path: ["poster_path", "posterPath"],
		backdrop_path: ["backdrop_path", "backdropPath"],
		number_of_seasons: ["number_of_seasons", "numberOfSeasons"],
		number_of_episodes: ["number_of_episodes", "numberOfEpisodes"],
	};
	const changes: Record<string, unknown> = {};
	for (const [canonical, names] of Object.entries(aliases)) {
		if (fm[canonical] !== undefined) {
			// Canonical keys can still contain legacy casing/spelling. Normalize
			// only the values that affect note recognition; all other values,
			// including unknown frontmatter, remain untouched.
			if (canonical === "media_type" && typeof fm[canonical] === "string") {
				const value = fm[canonical].toLowerCase();
				const normalized = value === "tv" || value === "series" ? "tv" : value === "movie" ? "movie" : null;
				if (normalized && normalized !== fm[canonical]) changes[canonical] = normalized;
			} else if (canonical === "status" && typeof fm[canonical] === "string") {
				const value = fm[canonical].toLowerCase();
				const normalized = value.includes("watch") && !value.includes("list") ? "watched" : value === "watchlist" ? "watchlist" : null;
				if (normalized && normalized !== fm[canonical]) changes[canonical] = normalized;
			}
			continue;
		}
		const source = names.find((name) => fm[name] !== undefined);
		if (source) {
			const value = fm[source];
			changes[canonical] = canonical === "media_type" && typeof value === "string"
				? value.toLowerCase() === "tv" || value.toLowerCase() === "series" ? "tv" : "movie"
				: canonical === "status" && typeof value === "string"
				? value.toLowerCase().includes("watch") && !value.toLowerCase().includes("list") ? "watched" : "watchlist"
				: value;
		}
	}
	if (fm.schema_version !== SCHEMA_VERSION) changes.schema_version = SCHEMA_VERSION;
	return changes;
}

function buildFrontmatterFields(entry: MediaEntryDraft): Array<[string, unknown]> {
	const fields: Array<[string, unknown]> = [
		["tmdb_id", entry.tmdbId],
		["media_type", entry.mediaType],
		["title", entry.title],
		["year", entry.year],
		["status", entry.status],
		["rating", entry.rating],
		["rating_scale", entry.ratingScale],
		["watched_date", entry.watchedDate],
		["watch_count", entry.watchCount],
		["date_added", entry.dateAdded],
		["poster_path", entry.posterPath],
		["backdrop_path", entry.backdropPath],
		["genres", entry.genres],
		["overview", entry.overview],
		["cast", (entry.cast ?? []).map((member) => ({
			tmdb_person_id: member.tmdbPersonId,
			name: member.name,
			character: member.character,
			profile_path: member.profilePath,
		}))],
		["original_language", entry.originalLanguage?.iso ?? null],
		["original_language_name", entry.originalLanguage?.displayName ?? null],
		["trailer_key", entry.trailerKey],
		["similar", (entry.similar ?? []).map((title) => ({
			tmdb_id: title.tmdbId,
			media_type: title.mediaType,
			title: title.title,
			year: title.year,
			poster_path: title.posterPath,
		}))],
	];

	if (entry.mediaType === "movie") {
		fields.push(["runtime", entry.runtime]);
		fields.push(["director", entry.director ?? null]);
	} else {
		fields.push(["number_of_seasons", entry.numberOfSeasons ?? null]);
		fields.push(["number_of_episodes", entry.numberOfEpisodes ?? null]);
		fields.push(["episode_runtime", entry.episodeRuntime ?? null]);
		fields.push(["creators", entry.creators ?? []]);
	}

	fields.push(["schema_version", SCHEMA_VERSION]);
	return fields;
}

function yamlScalar(value: unknown): string {
	if (value === null || value === undefined) return "null";
	if (typeof value === "number" || typeof value === "boolean") return String(value);
	if (Array.isArray(value)) return `[${value.map((v) => yamlScalar(v)).join(", ")}]`;
	if (typeof value === "object") return JSON.stringify(value);
	return yamlString(String(value));
}

export function parseCast(value: unknown): TMDBCastMember[] {
	if (!Array.isArray(value)) return [];
	return value.flatMap((item) => {
		if (!item || typeof item !== "object") return [];
		const cast = item as Record<string, unknown>;
		const profilePath = cast.profile_path ?? cast.profilePath;
		return typeof cast.tmdb_person_id === "number" && typeof cast.name === "string" && typeof cast.character === "string"
			&& (typeof profilePath === "string" || profilePath === null || profilePath === undefined)
			? [{ tmdbPersonId: cast.tmdb_person_id, name: cast.name, character: cast.character, profilePath: typeof profilePath === "string" ? profilePath : null }]
			: [];
	});
}

export function parseSimilar(value: unknown): TMDBSimilarTitle[] {
	if (!Array.isArray(value)) return [];
	return value.flatMap((item) => {
		if (!item || typeof item !== "object") return [];
		const similar = item as Record<string, unknown>;
		const posterPath = similar.poster_path ?? similar.posterPath;
		return typeof similar.tmdb_id === "number"
			&& (similar.media_type === "movie" || similar.media_type === "tv")
			&& typeof similar.title === "string"
			&& (typeof similar.year === "number" || similar.year === null)
			&& (typeof posterPath === "string" || posterPath === null || posterPath === undefined)
			? [{
				tmdbId: similar.tmdb_id,
				mediaType: similar.media_type,
				title: similar.title,
				year: similar.year,
				posterPath: typeof posterPath === "string" ? posterPath : null,
			}]
			: [];
	});
}

function yamlString(value: string): string {
	// Double-quoted YAML scalar — safe for titles/overviews containing
	// colons, quotes, etc. Collapse newlines since our fields are
	// single-line values.
	const escaped = value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\r?\n/g, " ");
	return `"${escaped}"`;
}

function serializeFrontmatter(fields: Array<[string, unknown]>): string {
	const lines = fields.map(([key, value]) => `${key}: ${yamlScalar(value)}`);
	return `---\n${lines.join("\n")}\n---\n`;
}

function serializeNoteContent(entry: MediaEntryDraft, watchLog: string | null = null): string {
	const known = new Set(buildFrontmatterFields(entry).map(([key]) => key));
	const extras = Object.entries(entry.extraFrontmatter ?? {}).filter(([key]) => !known.has(key));
	const frontmatter = serializeFrontmatter([...extras, ...buildFrontmatterFields(entry)]);

	const reviewBlock = ["## My Review", REVIEW_START, entry.review ?? "", REVIEW_END, "", "---"].join("\n");

	const watchLogBlock =
		watchLog !== null || entry.watchCount > 0
			? ["## Watch Log", WATCHLOG_START, watchLog ?? "", WATCHLOG_END, ""].join("\n")
			: "";

	return `${frontmatter}\n${reviewBlock}\n${watchLogBlock}`;
}