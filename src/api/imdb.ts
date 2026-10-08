/**
 * Extracts a title IMDb ID from a bare ID or a common IMDb title URL.
 * Examples covered by tests: tt0111161, HTTPS/www/mobile URLs, omitted
 * protocol, query/path suffixes, whitespace, and rejection of nm/co IDs.
 */
export function parseImdbId(input: string): string | null {
	const value = input.trim();
	const bare = value.match(/^tt\d{7,9}$/i);
	if (bare) return bare[0].toLowerCase();

	try {
		const url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(value) ? value : `https://${value}`);
		if (!/(^|\.)imdb\.com$/i.test(url.hostname)) return null;
		const match = url.pathname.match(/^\/title\/(tt\d{7,9})(?:\/|$)/i);
		return match ? match[1].toLowerCase() : null;
	} catch {
		return null;
	}
}
