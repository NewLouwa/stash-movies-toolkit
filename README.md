# Movies Toolkit for Stash

An independent MIT-licensed edition of **Movies Toolkit by allisless0**.
Based on [the original Stash Plugins project](https://gitlab.com/allisless0/stash-plugins/-/tree/603c471dc652bf638d08f50593c55493da80d27e/plugins/Movies)
version 1.11.1. The original authors retain their copyright. See [LICENSE](LICENSE).

## Install

In Stash, open Settings → Plugins, add this package source, then install Movies Toolkit.

    https://raw.githubusercontent.com/NewLouwa/stash-movies-toolkit/main/index.yml

This package uses the original Movies plugin ID. Back up your settings and
install only one edition. Keep other plugins on their existing sources.

## Changes in 1.15.0

Open **Audit & Repair** (`/movies?tab=audit`) for a local review of groups,
links, filename titles, release years, studio differences, incomplete metadata
and overlapping scene assignments. These are review signals. File titles and
years alone cannot establish the correct edition. Use the individual scene
check for optional fingerprint lookups.

- Examine a record and choose **Corriger la fiche** to preview a title, date,
  existing studio ID or URL change. The metadata and order button opens the
  existing movie editor.
- Choose the record to keep, then compare one duplicate at a time. Merging
  removes the redundant group record after confirmation. It requires the same
  title, non-empty URL list, scene IDs and scene numbers. Additional metadata,
  tags, covers or parent/child relations on the redundant record can block the
  operation. No video files are removed.
- Repair history is separate from the original Make/Fill history. Back up
  `.audit-repair` in the plugin directory before moving or reinstalling the
  plugin. It stores private metadata and cover backups locally. Undoing a merge
  recreates the removed record with a **new ID**, restoring scene associations
  and their order. Old bookmarks and external references are not rewritten.
  Avoid concurrent edits from other tools. A change to the previewed data
  blocks confirmation. Review an interrupted operation before retrying.

Find and By folder now consider shared existing movie membership even when
filenames differ from scraped titles. Foreground and task writes use a common
lock and check fresh memberships, resolved links and titles before creation.
An ambiguous match skips the write. Use Read again after resolving conflicts.

Run `python scripts/test_audit.py` and `node scripts/test_audit.js` offline.

## Changes in 1.14.0

After checking a movie, select **Valider les actrices…** on an individual
scene. Check the names you want, then review the confirmation. No box is
preselected. A missing profile is explicitly marked for creation. A name
inferred from the remaining cast requires a matching local profile. Ambiguous
matches are withheld. A new profile receives only name, gender and source ID.

The action adds links without replacing the existing cast. **Annuler le
dernier ajout** removes only the last set added to that scene from this browser
and leaves new profiles in the library. Undo uses a local browser receipt.
Clearing browser data removes that receipt. If the scene has changed, automatic
undo is blocked. Creation and linking are separate Stash operations, so after
an error check for profiles already created before retrying.
Run `node scripts/test_cast.js` for the offline write and rollback checks.

## Changes in 1.13.0

Open a movie candidate in Find and choose **Vérifier scènes et jaquettes**.
This optional read-only check uses the configured StashDB and ThePornDB
endpoints via Stash. It sends file fingerprints for the selected scenes.
Results are displayed per file only for exact fingerprints with a matching
fingerprint duration (within two seconds). Multiple conflicting hits from one
provider are withheld. A single residual name from the DVD cast can appear
as an unconfirmed suggestion. No cast, group or artwork is written by the check.

Select an Adult DVD Marketplace or ThePornDB edition to check cover dimensions.
For Marketplace records, an alternate cover requires a unique match on
normalized title, studio and release year. Links are offered for review.
Unnumbered first volumes require at least two matching cast names and a manual
choice. Use **Look again** to refresh a previously cached search.

## Changes in 1.12.0

- Separate known studios from titles and require matching volume numbers.
- Recognize DVD disc counts independently from series numbers.
- Search Adult DVD Marketplace by title and review DVD candidates before applying.
- Read Adult Film Database /video/ links through the Stash group scraper.
- Ask a configured StashDB endpoint for scene evidence when matching is uncertain.
  Only supported linked DVD records become suggestions. A text match cannot assign a scene.

Title searches send movie titles to third-party catalogues. Availability and
metadata quality vary. Adult Film Database requires a URL and an installed scraper.
The lookup cache is invalidated on upgrade. Rescan to refresh suggestions.

See the [original plugin guide](plugins/Movies/README.md) for the existing workflow.
Run the offline checks with `python scripts/test_dvd.py`. To package a committed
revision, run `python scripts/build_movies.py dist`, then publish the archive
and index from dist in the repository root.
