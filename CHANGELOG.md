[Français](fr/CHANGELOG.md)

# Release notes

## 3.0.0

- Review movies in a guided inbox with an optional quick review mode and a dedicated mobile view.
- Find ungrouped excerpts by movie link, scene number or catalogue ID. Include cast-only clues on demand. Compare fingerprints and editions without automatically linking scenes.
- Collapse matches below 40% and remove the manual diagnostics button from edition cards.

## 2.3.1

- Compare local performers, scene runtimes and studio aliases for partial DVDs. Show alternative versions and keep unverified links manual.

## 2.3.0

Choose **Split movie** on the movie group. Enter a title, year and studio, or paste the movie URL, TPDB ID or slug. Select an edition after checking the score and the runtime difference. A title match alone does not confirm the edition.

When the catalog has no linked scenes, Movie Splitter searches for individual credits. Tick only the candidates you recognize. **Check in player** opens a draft. Review boundaries before export. Film tags and scene tags stay separate. The optional Movie Splitter service is required for this workflow.

## 2.2.0

- Start playback from a movie or the Complete tab. Numbered scenes play in order and unnumbered originals stay out of the queue.
- With compatible Ember builds, jump to any scene in the playlist or exit movie mode. The standard Stash player also works.
- Start playback even when preloading is disabled. Illustrated guides show desktop and mobile controls.

## 2.1.0

Shared Stash-Plugins installation, manual Done state, existing movie reconciliation and TPDB scene handoff to the optional player.

## 2.0.0

- Install under the independent ID `MoviesToolkit`. Back up and remove `Movies` 1.x first. Restore settings and schedules manually.
- Search scenes or folders from local inventory without a Movie Splitter service. Keep all duration candidates visible when no split status is available.
- Validate the catalog on stock Stash v0.32.1 including removal, a clean install and replacement of 1.24.0.

## 1.24.0

- Check the Python backend, optional splitter and configured sources on first use. Keep inventory, tags and chapter navigation usable without the splitter.
- Compare movie and scene records across providers. Review fingerprints and actor credits per file. Inspect studio matches before creating records.
- Audit existing groups, review suggested repairs and compare editions field by field.
- Switch between English and French. See the [user guide](docs/usage.md) and [guide français](fr/docs/usage.md).
- Upgrade from the 1.15.0 catalog with the same plugin ID. Back up local state first. The optional splitter service is distributed separately.
