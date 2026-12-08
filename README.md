# CineVault

Track the movies and TV shows you've watched, or want to watch, as plain Markdown notes in your vault. CineVault fills in posters, cast, genres and other details from TMDB.

![Library view](images/library_view_desktop.jpg)
![Detail view](images/detail_modal_desktop.jpg)
![Adding an entry](images/add_entry_desktop.jpg)
![Dashboard: Discover](images/dashboard_desktop.jpg)

<p>
  <img src="images/library_view_mobile.jpg" alt="Library view on mobile" width="280">
  <img src="images/detail_view_mobile.jpg" alt="Detail view on mobile" width="280">
  <img src="images/dashboard_mobile.png" alt="Dashboard Discover tab on mobile" width="280">
  <img src="images/stats_mobile.png" alt="Dashboard Stats tab on mobile" width="280">
</p>

## Features

- **Search and add** movies and TV shows from TMDB, as watched or on your watchlist.
- **One note per title.** Your rating, review and watch dates live in its frontmatter, so the data stays yours and works with Dataview, Bases and search.
- **Library view** with Watchlist and Watched tabs, sorting, filters, and grid or list layouts.
- **Detail view** with backdrop, cast and recommendations, opened in a tab or a modal.
- **Dashboard**, sharing a tab with the library:
  - **Discover:** tonight's pick from your watchlist, a "Did you know?" fact, recommendations based on titles you loved, what's trending and what's in cinemas. Add any of them to your watchlist in one tap.
  - **Stats:** watches, hours watched, average rating and streaks, a calendar of watch days, and cards for your busiest month, top genre, rating spread and favourite director or creator.
- **Rewatches.** Every viewing is logged in the note's Watch Log.
- **Metadata refresh.** Review changes from TMDB before they are applied.
- **Notion import** for an existing movie database.
- Works on desktop and mobile.

## Getting started

1. Install CineVault and enable it.
2. Create a free account at [themoviedb.org](https://www.themoviedb.org/) and request an API key under **Settings → API**.
3. Paste the key into **Settings → CineVault** and click **Test connection**.
4. Run **CineVault: Add movie or TV show** from the command palette, or open the library from the ribbon.

By default notes go in `Movies & TV/`, split into `Movies` and `TV Shows`. You can change both in settings.

## Commands

| Command | What it does |
| --- | --- |
| Open library | Opens the library view |
| Open watchlist | Opens the library on the Watchlist tab |
| Open watched | Opens the library on the Watched tab |
| Open dashboard | Opens the dashboard on Discover |
| Open stats | Opens the dashboard on Stats |
| Add movie or TV show | Searches TMDB and adds a title |

## Settings

### Getting started

- **TMDB API key**: needed for search and metadata. **Test connection** checks that the key works.

### Display

- **Open details in**: what happens when you click a poster. *New tab* opens the details in a workspace tab. *Pop-up* opens them in a modal over whatever you have open.
- **Maximum rating**: the top of your rating scale, from 1 to 10 in 0.5 steps. Changing it only affects new ratings. Existing ratings keep the scale they were made on and are never rescaled.

### Library storage

These only affect new notes. Existing notes stay where they are and are still found.

- **Library folder**: where notes are saved (default `Movies & TV`). It's created the first time you add something.
- **Split movies and TV**: store movies and TV shows in separate subfolders inside the library folder.
- **Movies folder** / **TV shows folder**: the subfolder names (default `Movies` and `TV Shows`). Shown only when *Split movies and TV* is on.

### Metadata

- **Check for updates**: fetches the latest TMDB data for every title and lets you review each change before it's written. Your ratings, dates, reviews and notes are never touched.

### Import & export

- **Notion**: import an existing Notion database of movies and TV shows. Enter an [integration token](https://www.notion.so/my-integrations) and the database ID, then click **Import**. Each entry is matched against TMDB. Titles already in your library are left unchanged.

### Maintenance

- **Update notes to latest format**: rewrites notes made by older versions of CineVault into the current format. Custom frontmatter, reviews and watch logs are kept.

## Network use and privacy

CineVault makes network requests only to these services:

- **TMDB** (`api.themoviedb.org`, `image.tmdb.org`): searches, title details and images. Requires your own TMDB API key. Your search text and the TMDB IDs of the titles you open are sent to TMDB. When the dashboard's Discover tab is open, CineVault also fetches TMDB's trending list, the cinema listings for your region (taken from your app language), and recommendations for one title you've watched, which sends that title's TMDB ID. These lists are cached for 6 hours.
- **Notion** (`api.notion.com`): only when you run the Notion import, using the integration token you enter. CineVault reads that one database and never writes to Notion.

Your API key and token are stored in this plugin's `data.json` in your vault. CineVault has no telemetry or analytics, and it sends your notes, ratings and reviews nowhere.

This product uses the TMDB API but is not endorsed or certified by TMDB.

## Manual installation

Download `main.js`, `manifest.json` and `styles.css` from the [latest release](https://github.com/joebyjo/cinevault/releases) into `<vault>/.obsidian/plugins/cinevault/`, then reload Obsidian and enable the plugin.

## Development

```bash
npm install
npm run dev     # watch build
npm run build   # type-check and production build
npm test
```

## License

[MIT](LICENSE)
