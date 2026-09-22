import { requestUrl } from "obsidian";
import type { TMDBDetails, TMDBSearchResult } from "../api/tmdb-types";
import { TmdbService } from "../api/tmdb-service";
import { LibraryRepository } from "./library-repository";
import type { MediaEntry, MediaType } from "./models";

const NOTION_API_BASE = "https://api.notion.com/v1";

export interface NotionImportOptions {
    token: string;
    databaseId: string;
    onProgress?: (current: number, total: number, label: string) => void;
}

export interface NotionImportReport {
    total: number;
    imported: string[];
    alreadyExists: string[];
    couldNotMatch: string[];
    failed: string[];
    manualReview: string[];
}

interface NotionPage {
    id: string;
    properties: Record<string, NotionProperty>;
}

type NotionProperty = {
    type?: string;
    title?: NotionText[];
    rich_text?: NotionText[];
    select?: { name?: string } | null;
    url?: string | null;
    date?: { start?: string | null } | null;
    created_time?:  string | null;
    number?: number | null;
};

interface NotionText {
    plain_text?: string;
    text?: { content?: string };
}

interface NotionQueryResponse {
    results: NotionPage[];
    has_more: boolean;
    next_cursor: string | null;
}

interface LegacyPage {
    title: string;
    mediaType: MediaType | null;
    tmdbId: number | null;
    imdbId: string | null;
    year: number | null;
    rating: number | null;
    status: "watched" | "watchlist";
    watchedDate: string | null;
    review: string | null;
}

/**
 * Imports legacy Notion pages by translating them into the same details and
 * repository calls used by the CineVault UI. It never writes Notion-shaped
 * data to the vault.
 */
export class NotionImporter {
    constructor(
        private readonly tmdbService: TmdbService,
        private readonly repository: LibraryRepository,
        private readonly getMaxRating: () => number
    ) { }

    async run(options: NotionImportOptions): Promise<NotionImportReport> {
        const pages = await fetchAllPages(options);
        const report: NotionImportReport = {
            total: pages.length,
            imported: [],
            alreadyExists: [],
            couldNotMatch: [],
            failed: [],
            manualReview: [],
        };

        const orderedPages = pages.reverse();
        for (let index = 0; index < orderedPages.length; index++) {
            const page = orderedPages[index];
            const legacy = readLegacyPage(page);
            const label = legacy.title || page.id;
            options.onProgress?.(index + 1, orderedPages.length, label);
            try {
                const candidate = await this.match(legacy);
                if (!candidate) {
                    report.couldNotMatch.push(label);
                    report.manualReview.push(label);
                    continue;
                }
                if (this.repository.isInLibrary(candidate.mediaType, candidate.tmdbId)) {
                    report.alreadyExists.push(`${candidate.title} (${candidate.year ?? "unknown year"})`);
                    continue;
                }

                const details = await this.tmdbService.getDetails(candidate.tmdbId, candidate.mediaType);
                if (this.repository.isInLibrary(details.mediaType, details.tmdbId)) {
                    report.alreadyExists.push(`${details.title} (${details.year ?? "unknown year"})`);
                    continue;
                }
                const imported = await this.create(details, legacy);
                report.imported.push(`${imported.title} (${imported.year ?? "unknown year"})`);
            } catch (err) {
                console.error(`CineVault: failed to import Notion entry "${label}".`, err);
                report.failed.push(label);
                report.manualReview.push(label);
            }
        }
        return report;
    }

    private async match(page: LegacyPage): Promise<TMDBSearchResult | null> {
        if (page.tmdbId !== null && page.mediaType) {
            return { tmdbId: page.tmdbId, mediaType: page.mediaType, title: page.title, year: page.year, posterPath: null, overview: "", popularity: 0 };
        }
        if (page.imdbId) {
            const matches = await this.tmdbService.findByImdbId(page.imdbId);
            const filtered = page.mediaType ? matches.filter((m) => m.mediaType === page.mediaType) : matches;
            if (filtered.length === 1) return filtered[0];
            if (filtered.length > 1 && page.year !== null) {
                const byYear = filtered.filter((m) => m.year === page.year);
                if (byYear.length === 1) return byYear[0];
            }
        }
        if (!page.title.trim() || page.year === null) return null;
        const results = (await this.tmdbService.search(page.title)).filter(
            (result) => result.year === page.year && (!page.mediaType || result.mediaType === page.mediaType)
        );
        return results.length === 1 ? results[0] : null;
    }

    private create(details: TMDBDetails, page: LegacyPage): Promise<MediaEntry> {
        const status = page.status === "watched" ? "watched" : "watchlist";
        const rating = page.rating !== null && page.rating >= 0.5 && page.rating <= this.getMaxRating() ? page.rating : null;
        return status === "watched"
            ? this.repository.addAsWatched(details, {
                rating,
                review: page.review,
                watchedDate: page.watchedDate ?? undefined,
            })
            : this.repository.addToWatchlist(details, { review: page.review });
    }
}

async function fetchAllPages(options: NotionImportOptions): Promise<NotionPage[]> {
    if (!options.token.trim() || !options.databaseId.trim()) throw new Error("Notion token and database ID are required.");
    const pages: NotionPage[] = [];
    let cursor: string | undefined;
    do {
        const body: Record<string, unknown> = { page_size: 100 };
        if (cursor) body.start_cursor = cursor;
        const response = await requestUrl({
            url: `${NOTION_API_BASE}/databases/${encodeURIComponent(options.databaseId)}/query`,
            method: "POST",
            headers: {
                Authorization: `Bearer ${options.token}`,
                "Notion-Version": "2022-06-28",
                "Content-Type": "application/json",
            },
            body: JSON.stringify(body),
        });
        const data = response.json as NotionQueryResponse;
        pages.push(...data.results);
        cursor = data.has_more ? data.next_cursor ?? undefined : undefined;
    } while (cursor);
    return pages;
}

function readLegacyPage(page: NotionPage): LegacyPage {
    const p = page.properties;
    const value = (names: string[]): string | null => {
        for (const name of names) {
            const prop = p[name];
            const text = prop?.title ?? prop?.rich_text;
            if (text?.length) return text.map((part) => part.plain_text ?? part.text?.content ?? "").join("").trim() || null;
            if (prop?.select?.name) return prop.select.name.trim();
            if (prop?.url) return prop.url.trim();
        }
        return null;
    };
    const number = (names: string[]): number | null => {
        for (const name of names) if (typeof p[name]?.number === "number") return p[name].number;
        const raw = value(names);
        if (raw !== null && Number.isFinite(Number(raw))) return Number(raw);
        return null;
    };
    const date = (names: string[]): string | null => {
        for (const name of names) {
            const prop = p[name];
            if (prop?.date?.start) return prop.date.start.slice(0, 10);
            if (prop?.created_time) return prop.created_time.slice(0, 10);
        }
        return null;
    };
    const rawType = value(["Type", "Media Type", "media_type"])?.toLowerCase();
    const rawStatus = value(["Status", "Watch Status", "status"])?.toLowerCase() ?? "";
    const rawRating = value(["Score /5", "Rating", "rating"]);
    const parsedStars = rawRating ? rawRating.match(/⭐/g)?.length : null;
    const numericRating = rawRating ? Number(rawRating) : NaN;
    const link = value(["IMDb ID", "IMDb", "Link", "URL"]) ?? "";
    const watchedDate = date(["Watched Date", "Watch Date", "Date Watched", "Created time"]);
    const relevantDate = date(["Publishing/Release Date", "Release Date"]);
    return {
        title: value(["Name", "Title", "title"]) ?? "",
        mediaType: rawType?.includes("tv") || rawType?.includes("series") ? "tv" : rawType?.includes("movie") ? "movie" : null,
        tmdbId: number(["TMDB ID", "tmdb_id", "TMDB"]),
        imdbId: link.match(/(tt\d{6,})/i)?.[1] ?? (link.startsWith("tt") ? link : null),
        year: number(["Year", "Release Year"]) ?? (() => {
            const release = date(["Publishing/Release Date", "Release Date"]);
            return release ? Number(release.slice(0, 4)) : null;
        })(),
        rating: parsedStars ?? (Number.isFinite(numericRating) ? numericRating : null),
        status: rawStatus === "finished" || (rawStatus.includes("watch") && !rawStatus.includes("list")) ? "watched" : "watchlist",
        // Legacy Notion data has no dedicated watch date in many databases.
        // Retain its release date rather than silently replacing it with today.
        watchedDate: watchedDate ?? relevantDate,
        review: value(["Review", "Summary", "review", "summary"]),
    };
}
