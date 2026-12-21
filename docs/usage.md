# Using Movies Toolkit

English · [Français](../fr/docs/usage.md) · [Overview](../README.md) · [Technical guide](technique.md)

## Start here

Open **Movies Toolkit** in the Stash top bar or go to `/movies?tab=full`. The header defaults to English. Select **Français** to switch languages. This browser remembers your choice for the site. Catalog titles, performer names, Stash menus and the separate Movie Splitter player keep their own language.

| Goal | Tab |
| --- | --- |
| Find long files and resume splits | To do |
| Find a movie from scenes or folders | Identify |
| Add covers, links and missing details | Complete |
| Navigate within a single file | Chapters |
| Check duplicates and conflicting records | Audit |
| Review recorded changes and available undo actions | History |

**Settings** lets you choose between a main menu shortcut, a top bar shortcut and a hidden shortcut. The native library is at `/groups`.

## Compare editions

1. Open a candidate in **Identify** or a group in **Complete**. Choose **Find metadata** for an existing group.
2. Use **Compare editions** or **Find other editions**. The latter sends the title to configured sources. Scores describe how closely available fields match. Check the title, studio, volume, year and cast before selecting an edition.
3. Click **Compare** to load a second record. Select the values to keep, including front and back covers separately. A check mark indicates the selected source. Use **Show covers** for missing cached previews.
4. Review the fields before confirming. Existing groups receive missing fields only. Links and tags come from the primary source. **Reset** returns to automatic priorities.

Choices remain temporary until confirmation. Switching the additional edition clears choices made from it. Changing the primary edition or starting a fresh lookup resets the selection.

## Work with a full movie

1. In **To do**, choose the minimum duration (70 minutes by default) and click **Scan library**. Duration identifies candidates only. The scan leaves the records unchanged.
2. Under **Needs identification**, confirm the title, volume and year. Compare scene lists and studios when several editions exist.
3. Under **In progress**, choose **Resume** or **Finish splitting**. **Metadata** lets you repeat the search and compare the results with saved segments.
4. Check timestamps and each scene record in the player before approving. Follow progress with **Track**. Find finished exports under **Completed**. **All** includes all three states.

![Full movie inventory](images/films.png)

Splitting needs Movie Splitter. **Chapters** provides navigation within an existing file.

### Tag a selection

Select records individually or select all filtered results across pages. Changing filters retains selections. Check the entire list in **Preview batch** before confirming.

Enter an existing tag name or a unique alias. Multi-file records are excluded. Other tags and the Organized flag are preserved. Only the last verified batch can be undone in this session while the affected data remains unchanged. Refresh the list after an interruption.

## Identify and complete records

In **Identify**, select **By scene** or **By folder**. Check source availability under **Settings**. Search part of the folder path, then check the edition, order and performers for each scene. A cover alone cannot establish a match.

![Folder search](images/dossiers.png)

In **Complete**, check the links and available covers before confirming. A missing back cover remains flagged after adding the front. See the [plugin reference](../plugins/Movies/README.md) for verified studio creation, scene enrichment and multi-file scoring.

![Incomplete records](images/completer.png)

## Why does a corrected group still appear in Audit?

Choose **Edit details**, review the changes and confirm. The audit reads the group again. It leaves **To do** once the final active warning is resolved and remains visible in **All**.

![Audit warnings](images/audit.png)

A 2024 reissue may use 2020 files. Correcting the studio leaves the three-year date warning active. Use **Confirm identification** if you verified the edition. This browser stores that decision. New evidence can reopen it. Missing fields are tracked separately.

Before merging duplicates, check which group you want to keep and back up Stash. Restoring a merged group can assign a new ID.

## Standalone web scenes

A single local video can belong to a movie with several scenes. **Check related movies on TPDB** checks the scene record and up to five associated movies. An empty parent list differs from an unreachable or incomplete catalog.

A scene URL from TPDB or Data18 without a separate recognized movie link triggers a warning on single-video groups. IAFD also lists web releases. Regular creation jobs skip these cases. No existing groups are deleted.

## Find missing scenes

In **Complete** or **Audit**, expand a group and select **Movie scenes → Search Stash**. The plugin compares TPDB catalog IDs with local scene URLs and IDs on the server. For a single video without a movie link, a unique inferred parent can be previewed. Confirm its link before associating scenes.

- The count shows confirmed main scenes with likely extras listed separately. A long file stays separate. A missing catalog list does not prove files are missing.
- A matching normalized title within three seconds is a clue. Duration alone can point to misplaced group members. Neither authorizes linking.
- **Link…** requires a movie link, a free position and an unambiguous ID match. Suspected extras and conflicting identifiers block the action. The server checks the preview against current data.
- Confirm the position. Other memberships remain intact. Use **History** to undo the association.

## Correct TPDB scene links

Open **Complete → All** or expand a group in **Audit**. The group needs a single TPDB movie link. Select **Check fingerprints**. Remote previews can load images from the source site.

Compare local and catalog thumbnails, durations and cast. A bonus can shift the catalog numbering. File order stays unchanged. **Fix TPDB links** applies to entries marked **Needs correction**. Each requires one file, a unique match, both pHash and OSHash and a duration within two seconds of each published fingerprint. The check compares fingerprints on the server.

Confirmation replaces affected TPDB scene URLs and IDs only. Titles, cast, images, other links, memberships and files stay intact. Changes since preview can invalidate the operation. Updates are individual. If interrupted, check **History** to undo the batch or run another preview to find remaining differences.

## Play movie

Open a group or the Complete list and choose **Play movie**. Positive scene numbers determine playback order. Unnumbered files and scene zero are skipped when numbered scenes exist, so a retained original does not play twice. If no file is numbered, playback follows ascending scene IDs. Check the order first.

Use Previous, Next or Leave movie mode in this tab. The last scene ends the queue. With a compatible Ember playlist, choose a scene directly from the player sidebar. If the browser blocks automatic playback, press Play on the native player.
