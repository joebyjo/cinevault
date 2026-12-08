import { seededIndex } from "./discover";
import type { MediaEntry } from "./models";

/** One "Did you know?" fact about a title. */
export interface TriviaFact {
	text: string;
	/** Shown under the fact, e.g. "From your library". */
	source: string;
	/** Optional "Read more" link. */
	url?: string;
}

/**
 * A place facts come from. To add one (TMDB, Wikipedia, OMDb…), implement
 * this and add it to the list passed to TriviaService in main.ts.
 */
export interface TriviaProvider {
	id: string;
	label: string;
	isConfigured(): boolean;
	getFacts(entry: MediaEntry, opts: { signal?: AbortSignal }): Promise<TriviaFact[]>;
}

/** Pools facts from every configured provider; one failing never hides the others. */
export class TriviaService {
	private readonly cache = new Map<string, Promise<TriviaFact[]>>();

	constructor(private readonly providers: TriviaProvider[]) {}

	/** One fact for `entry`, the same one for the same seed; null when there are none. */
	async getFact(entry: MediaEntry, seed: string): Promise<TriviaFact | null> {
		let facts = this.cache.get(entry.id);
		if (!facts) {
			facts = this.collect(entry);
			this.cache.set(entry.id, facts);
		}
		const list = await facts;
		return list.length ? list[seededIndex(seed, list.length)] : null;
	}

	/** Call when the library changes, since some facts are about it. */
	clearCache(): void {
		this.cache.clear();
	}

	// shortcut: no per-provider timeout; add one (via the signal) with the first network source.
	private async collect(entry: MediaEntry): Promise<TriviaFact[]> {
		const configured = this.providers.filter((p) => p.isConfigured());
		const results = await Promise.all(
			configured.map((p) =>
				p.getFacts(entry, {}).catch((err) => {
					console.warn(`CineVault: trivia source "${p.label}" failed.`, err);
					return [];
				})
			)
		);
		return results.flat();
	}
}

const LIBRARY_SOURCE = "From your library";

function plural(n: number, one: string, many = `${one}s`): string {
	return `${n} ${n === 1 ? one : many}`;
}

function formatRuntime(minutes: number): string {
	const h = Math.floor(minutes / 60);
	return h ? `${h}h ${minutes % 60}m` : `${minutes}m`;
}

/** Facts made from your own library, so the card works with no outside source. */
export class LibraryTriviaProvider implements TriviaProvider {
	readonly id = "library";
	readonly label = "Your library";

	constructor(
		private readonly getEntries: () => MediaEntry[],
		private readonly getMaxRating: () => number,
		private readonly today: () => string
	) {}

	isConfigured(): boolean {
		return true;
	}

	async getFacts(entry: MediaEntry): Promise<TriviaFact[]> {
		return libraryFacts(entry, this.getEntries(), this.getMaxRating(), this.today()).map((text) => ({ text, source: LIBRARY_SOURCE }));
	}
}

export function libraryFacts(entry: MediaEntry, entries: MediaEntry[], maxRating: number, today: string): string[] {
	const watched = entries.filter((e) => e.status === "watched" && e.id !== entry.id);
	const facts: string[] = [];

	if (entry.status === "watchlist") {
		const days = Math.floor((Date.parse(today) - Date.parse(entry.dateAdded.slice(0, 10))) / 86_400_000);
		if (days >= 2) facts.push(`It's been on your watchlist for ${days} days.`);
	}

	const people = entry.mediaType === "movie" ? (entry.director ? [entry.director] : []) : entry.creators ?? [];
	for (const person of people) {
		const theirs = watched.filter((e) => (e.mediaType === "movie" ? e.director === person : e.creators?.includes(person)));
		if (!theirs.length) continue;
		const rated = theirs.filter((e) => e.rating !== null && e.ratingScale);
		const avg = rated.length ? (rated.reduce((s, e) => s + e.rating! / e.ratingScale!, 0) / rated.length) * maxRating : null;
		const kind = entry.mediaType === "movie" ? "film" : "show";
		facts.push(`You've watched ${plural(theirs.length, `other ${kind}`)} by ${person}${avg === null ? "." : `, rating them ${avg.toFixed(1)}★ on average.`}`);
	}

	let topActor: { name: string; count: number } | null = null;
	for (const member of entry.cast ?? []) {
		const count = watched.filter((e) => e.cast?.some((c) => c.tmdbPersonId === member.tmdbPersonId)).length;
		if (count >= 2 && count > (topActor?.count ?? 0)) topActor = { name: member.name, count };
	}
	if (topActor) facts.push(`${topActor.name} is in ${topActor.count} titles you've watched.`);

	if (entry.year) {
		const sameYear = watched.filter((e) => e.year === entry.year).length;
		if (sameYear >= 2) facts.push(`You've watched ${sameYear} other titles from ${entry.year}.`);
	}

	const lang = entry.originalLanguage;
	if (lang && lang.iso !== "en") {
		const same = watched.filter((e) => e.originalLanguage?.iso === lang.iso).length;
		if (same) facts.push(`You've watched ${plural(same, "other title")} in ${lang.displayName}.`);
	}

	const runtimes = watched.filter((e) => e.mediaType === "movie" && e.runtime).map((e) => e.runtime!);
	if (entry.mediaType === "movie" && entry.runtime && runtimes.length >= 5) {
		const longerThan = Math.round((runtimes.filter((r) => r < entry.runtime!).length / runtimes.length) * 100);
		facts.push(longerThan >= 50
			? `At ${formatRuntime(entry.runtime)}, it's longer than ${longerThan}% of the movies you've watched.`
			: `At ${formatRuntime(entry.runtime)}, it's shorter than ${100 - longerThan}% of the movies you've watched.`);
	}

	return facts;
}
