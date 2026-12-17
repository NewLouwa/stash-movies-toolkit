# Movies Toolkit · Technical guide

English · [Français](../fr/docs/technique.md)

[Overview](../README.md) · [User guide](usage.md)

## Installation and upgrades

1. Back up Stash configuration, its database and the installed plugin folder including hidden files. Wait for tasks to finish.
2. Verify the archive version and SHA-256 against `index.yml`. The package includes the manifest, JavaScript, Python, English and French plugin references and the license. Stash needs Python 3.
3. Install the Movies folder under the plugin directory. On upgrades replace distributed files in place, retaining local data. Keep one manifest with the ID `Movies`.
4. Reload Stash plugins, refresh the browser and visit `/movies?tab=full`. Verify the version, navigation shortcut and providers. Use the [migration checklist](installation.md) before changing sources.

## Components

`Movies.js` renders the page, uses Stash GraphQL and manages previews. `Movies.py` queries providers, verifies inputs and runs jobs. Stash owns the library. The native library route is `/groups`. The plugin maintains its own shortcut as Stash rebuilds the menu. Supported `tab` values are `full`, `find`, `folder`, `movies`, `chapters`, `audit`, `history` and `sources`. Use `g` to open a group.

Inventory reads use pages of 100, with 30 rows displayed per page. Tag changes use batches of 40 followed by verification. Interrupted runs can leave partial updates. Selection and the most recent batch undo live in memory.

## Localization

The header stores `en` or `fr` under `movies.ui.language` in site storage. English is the fallback. Use `uiText(en, fr)` for authored browser copy and `ui_text(en, fr)` for server messages. The browser supplies `uiLanguage` in plugin operations. Keep catalog values, URLs, internal status keys and audit signatures independent of display language. Stash, remote providers and the separate player control their own text.

## Movie Splitter

The `mediaRequest` bridge handles actions including `previewScene` and `commitScene`. The separately installed adapter at `<Stash config>/mediaindexer/toolkit.py` runs with the current interpreter and `-I -B`. Neither service nor secrets are included.

The process receives JSON with the action, scene and request. Limits are 300,000 input bytes, 4,000,000 output bytes and 165 seconds. Check adapter installation, permissions and service logs before restarting missing jobs.

## Audit and persistence

Warnings are recomputed from groups and scenes. Applying a correction checks the preview token and reads the affected groups again. The active view lists duplicates, conflicts and unresolved identifications. Missing fields have a separate filter.

`movies.audit.identity.<id>` stores evidence for an accepted identification, including title, links, date, studio and scene membership. Changed evidence invalidates the decision. Clearing site data or changing browsers loses local acknowledgements.

Retain `.audit-repair` for correction history and `results.json` for results. The server coordinates writes via `.movie-write.lock`. Undoing a merge can assign a new ID to the recreated group.

## Privacy

Configured providers can receive titles, links or fingerprints. Keep credentials in server settings. Exclude logs, cache, backups, local browser data and private screenshots from commits.

## Tests and packaging

Run from the repository root with Git, Node, Python and Playwright for Python with Edge installed.

```sh
node --check plugins/Movies/Movies.js
node scripts/test_audit.js
node scripts/test_cast.js
python scripts/test_audit.py
python scripts/test_dvd.py
python scripts/test_full.py
python scripts/test_editions.py
python scripts/test_inventory.py
python scripts/test_proof.py
python scripts/test_scene_enrichment.py
python scripts/test_sources.py
python scripts/test_sources_ui.py
python scripts/test_verified_studios.py
python scripts/capture_ui.py
```

Inspect the synthetic screenshots under `docs/images` and `fr/docs/images`. The browser checks use mocked data and do not export media. Run `python scripts/build_movies.py dist` after committing. The builder reads committed files from HEAD. Compare the archive SHA-256 to the resulting index before installation.
