/** TMDB codes that aren't real ISO 639-1, so Intl can't name them. */
const TMDB_SPECIAL: Record<string, string> = { cn: "Cantonese", xx: "No language" };

let names: Intl.DisplayNames | null = null;

/**
 * English name for a TMDB language code ("en" → "English"), derived from the
 * code alone so every note with the same code gets the same label. English to
 * match the rest of the plugin's UI. Falls back to the code if unknown.
 */
export function languageName(iso: string): string {
	if (TMDB_SPECIAL[iso]) return TMDB_SPECIAL[iso];
	try {
		names ??= new Intl.DisplayNames(["en"], { type: "language", fallback: "code" });
		return names.of(iso) ?? iso;
	} catch {
		return iso; // malformed code, or a runtime without Intl.DisplayNames
	}
}
