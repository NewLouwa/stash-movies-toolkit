# Movies Toolkit for Stash

[![Plugin checks](https://github.com/NewLouwa/stash-movies-toolkit/actions/workflows/tests.yml/badge.svg)](https://github.com/NewLouwa/stash-movies-toolkit/actions/workflows/tests.yml) · [MIT](LICENSE)

English · [Français](fr/README.md) · [Install](#install-in-stash) · [Play a movie](#play-a-movie) · [User guide](docs/usage.md) · [Troubleshooting](#troubleshooting)

## Inbox in 3.0

- **Full movies** reads indexed Stash videos in pages of 100, starting at 70 minutes by default. Pick a title and follow the action on its card. Movie Splitter is optional for inventory and required for cutting.
- **Possible excerpts** reads ungrouped single-file scenes of any length. Movie links, numbered scenes and catalogue IDs come first. Enable **Include cast only** to search by performer too. Compare fingerprints or enter a movie title to compare editions. Each external lookup requires a separate action. Results never change group membership.
- **Quick review** is optional. J and K navigate, Enter opens the primary action and Escape exits the mode. Confirmations still apply. **Batch & queue** opens advanced tools.


Turn a folder of scenes into a movie you can watch in order. Match files to an edition, compare covers and fix misplaced scenes without leaving Stash.

![Ember playing the first of four scenes with the current scene highlighted in the playlist](docs/images/ember.png)

*Continuous playback requires Movies Toolkit 2.2.0 or later. Check the [release notes](https://github.com/NewLouwa/stash-movies-toolkit/releases) before installing a packaged version. [Ember](https://github.com/NewLouwa/StashEmber) adds the side playlist. Movies Toolkit also works with the standard Stash player.*

## Split a movie

Choose **Split movie** on the movie group. Enter a title, year and studio, or paste the movie URL, TPDB ID or slug. Select an edition after checking the score and the runtime difference. A title match alone does not confirm the edition.

When the catalog has no linked scenes, Movie Splitter searches for individual credits. Tick only the candidates you recognize. **Check in player** opens a draft. Review boundaries before export. Film tags and scene tags stay separate. The optional Movie Splitter service is required for this workflow.

## Analysis queue in Full movies

With the optional Movie Splitter queue adapter and a configured batch, scan the library to show the queue. Use **Refresh status** to see progress, **Pause** to stop analysis temporarily and **Start / resume** to continue. Refresh the library to open new plans under **In progress → Resume**.

One film runs at a time. Existing reviews are preserved. The queue pauses during splits, other Stash jobs and high disk pressure. Results are suggestions for review. No clips or markers are created. This integration requires the updated interface and adapter and is not included in the published 2.2.0 package.

## Install in Stash

You need Python 3 available as `python` **where Stash runs**. No extra Python packages are needed. You can scan files, navigate chapters and play local groups without a provider key.

> **Upgrading from 1.x?** Back up the database, settings and plugin folder first. Remove `Movies` before installing `MoviesToolkit`. They share the same page. Recreate your settings and schedules. See [migration and ZIP recovery](docs/installation.md).

1. Open **Settings → Plugins**. If **Stash-Plugins** is missing, add it once with local folder `stash-plugins` and this source URL.

   ```text
   https://newlouwa.github.io/Stash-Plugins/index.yml
   ```

2. Refresh sources. Under **Stash-Plugins**, select **Install** or **Update** for **Movies Toolkit**.
3. Refresh the browser. Open **Movies Toolkit** in the top bar and check the first-run panel. Switch to **Français** in the header if desired. The choice is saved in this browser.

## Play a movie

1. Open **Movies** (`/groups`) and choose a movie. Check the scene numbers on its cards.
2. Select **Play movie**. Playback starts at the first numbered scene and advances when each video ends.
3. In Ember, choose any scene in the playlist or use **Exit movie** to return to regular playback. On mobile, scroll below the video.

![Movie page with five files and the Play movie button above the scene cards](docs/images/group.png)

**Why five files but four entries?** In this example the group contains four numbered scenes and an unnumbered original. When positive scene numbers exist, the queue skips unnumbered and zero-numbered files. Otherwise it includes all playable entries. Leave the original unnumbered to avoid playing it twice.

<details>
<summary>See the mobile player</summary>

<img src="docs/images/mobile.png" width="300" alt="Mobile Ember player with the scene counter and Exit movie below the video">

</details>

## Build and check your library

### Find a full movie

In **To do**, set a minimum duration and select **Scan library**. The scan lists candidates without changing Stash. A long runtime alone does not confirm a movie.

![Three synthetic files above the 70-minute threshold](docs/images/inventory.png)

### Identify an edition

Use **Identify** to start with scenes or a folder. Check the year, studio, cast and scene order before accepting a match. **Compare editions** lets you choose individual fields, including front and back covers.

<details>
<summary>See a folder search with fictional titles</summary>

![Folder search and sample folders](docs/images/dossiers.png)

</details>

### Complete a record

Open **Complete** and expand a movie to see what is missing. Compare sources before confirming. Existing groups keep populated fields. You can also launch playback from this list.

![Records missing dates, directors, synopses or durations](docs/images/records.png)

### Navigate a single file

Use **Chapters** to jump within a long video. During playback press **C** to add a chapter or **Shift+C** to remove the current one. Chapters keep the video intact. Creating separate video files requires the optional Movie Splitter service and its adapter.

![Chapter overview for three synthetic movies](docs/images/chapters-list.png)

### Check conflicting links

Open **Audit** and select **Review**. Here a scene belongs to two groups. Check whether both editions should include it before removing a link. **History** lists recorded changes and available undo actions.

![Group audit showing two groups that share a scene](docs/images/checks.png)

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Missing shortcut | Open `/movies?tab=full` directly, check shortcut settings and reload plugins. |
| No playback button | Check the installed release, group membership and local video files. Refresh the browser after updating. |
| No side playlist | Use a compatible Ember build and start playback with **Play movie**. Opening a single scene does not create a queue. |
| No split controls | Movie Splitter runs separately. Check its adapter in the first-run panel. |

**Privacy.** External lookups can send titles and identifiers to configured providers. Read the [privacy notes](PRIVACY.md) before enabling them.

[Technical guide](docs/technique.md) · [Plugin reference](plugins/Movies/README.md) · [Releases](https://github.com/NewLouwa/stash-movies-toolkit/releases)

*Player and library captures use an isolated Stash 0.32.1 Docker instance, synthetic landscapes and a compatible Ember build. The folder example uses [offline fixtures](scripts/capture_ui.py).*

## Licensing and distribution

An independent MIT-licensed edition of **Movies Toolkit by allisless0**.
Based on [the original Stash Plugins project](https://gitlab.com/allisless0/stash-plugins/-/tree/603c471dc652bf638d08f50593c55493da80d27e/plugins/Movies)
version 1.11.1. The original authors retain their copyright. See [LICENSE](LICENSE).
