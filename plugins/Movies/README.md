# Movies Toolkit

**Play a movie** — Open a movie or the **Complete** list and choose **Play movie**. Number the scenes in the group and leave the original unnumbered. With Ember, select a scene from the playlist or choose **Exit movie**.

English · [Français](fr/README.md)

## Inbox in 3.0

- **Full movies** reads indexed Stash videos in pages of 100, starting at 70 minutes by default. Pick a title and follow the action on its card. Movie Splitter is optional for inventory and required for cutting.
- **Possible excerpts** reads ungrouped single-file scenes of any length. Movie links, numbered scenes and catalogue IDs come first. Enable **Include cast only** to search by performer too. Compare fingerprints or enter a movie title to compare editions. Each external lookup requires a separate action. Results never change group membership.
- **Quick review** is optional. J and K navigate, Enter opens the primary action and Escape exits the mode. Confirmations still apply. **Batch & queue** opens advanced tools.


Open **Movies Toolkit** in the top bar or visit `/movies?tab=full`. The header lets you switch between English (default) and French. The browser saves the preference for this site. The native Stash library remains available at `/groups`.

## Split a movie

Choose **Split movie** on the movie group. Enter a title, year and studio, or paste the movie URL, TPDB ID or slug. Select an edition after checking the score and the runtime difference. A title match alone does not confirm the edition.

When the catalog has no linked scenes, Movie Splitter searches for individual credits. Tick only the candidates you recognize. **Check in player** opens a draft. Review boundaries before export. Film tags and scene tags stay separate. The optional Movie Splitter service is required for this workflow.

## Install and update

1. Open **Settings → Plugins** and check your sources. If **Stash-Plugins** is listed, skip to step 2. Otherwise add it once with local folder `stash-plugins` and this URL.

   ```text
   https://newlouwa.github.io/Stash-Plugins/index.yml
   ```

2. Refresh sources. Under **Stash-Plugins**, install **Movies Toolkit** or choose **Update** for an existing installation from this source.
3. Refresh your browser, open **Movies Toolkit** and check the version in Settings. Reload plugins if the shortcut is missing.

Using another source or a modified build? [Read the migration and ZIP recovery guide](https://github.com/NewLouwa/stash-movies-toolkit/blob/main/docs/installation.md) before switching sources.

## Verified studios

Movies Toolkit reuses existing studios by name, alias, domain label or unique remote ID. With **Add verified studios only** enabled, it creates a studio only after an exact, unambiguous catalog match with a remote ID. Unknown domains, conflicts and unavailable lookups stay pending. Logos are added when a trusted source provides one.

## Verify and enrich scenes

Opening a likely TPDB Scenes match with two to twelve files starts a check. Only scores below 40% appear under **Weak matches**. Review studio and title warnings before choosing an edition.

The plugin checks OSHash and pHash with a two-second duration tolerance. When both match, it can look for another TPDB release using title, studio, cast and dates when present on both records. Ambiguous releases are skipped. Alternate runtimes are shown for comparison. If every scene is verified and the combined cast matches exactly, the cast score reaches ten points without double counting.

**Enrich this scene** offers missing fields and verified links. Select each field explicitly, including any thumbnail replacement. Missing studios remain suggestions. **Review actresses** has a separate confirmation and undo. Undoing cast links leaves metadata and thumbnails untouched. Local scene order stays intact.

## Identify a movie across multiple files

Title searches include TPDB Scenes when a key is configured. Use **Find other editions** on linked records. **Compare metadata** shows the available fields. **Create movie…** opens a confirmation. A single scene result cannot establish a movie for a lone file. **Ignore** hides a suggestion in the current view.

Title contributes 35 points, studio 25, duration 20, cast 10, year 5 and scene count 5. Missing criteria contribute zero. A weak title with a contradictory studio divides the score by four. A close title without a conflicting studio can be marked likely from 75 points.

The common folder may name a studio or prefix the movie title with it. Ambiguous aliases are left for review. Compare the combined local runtime against the published variants. A scene-level result supplies movie context without assigning the same scene identity to every file.

## Earlier reference



Its panels follow your Stash theme: with the Flexoki theme plugin they use Flexoki's
colours, without it they take the background, cards and text of whatever theme is on
(Stash's own, a light theme, your custom CSS), and the colours that mean something
(green done, red delete, blue links) are made lighter or darker so they stay readable.

## Setup

The page shows which sources are available. For more details and scene times, configure one or both of these providers:

- **Adult Empire**: install its scraper (Settings > Metadata Providers >
  Available Scrapers > "AdultEmpire"). Covers, details and scene times.
- **ThePornDB**: get a free API key at theporndb.net and paste it at the
  top of the page's **Settings** tab. Scene lists and scene details. Scenes Toolkit's key is
  used if you have one there.

Optional: the **IAFD** and **data18** scrapers read links your scenes may
already have.

The plugin needs **Python 3** on the Stash server. Stash's Docker image
has it. If the page says **Update the server part**, the plugin's server
part on your Stash is older than the page: update Movies Toolkit in
Settings > Plugins and press Reload plugins. It keeps working meanwhile;
it only lacks what came since.

A link can open a tab directly: `/movies?tab=find`, `?tab=folder`, `?tab=movies`,
`?tab=chapters`, `?tab=history` or `?tab=sources` (Insights' Movies tab
links this way). The tab stays in the address, and clicking a tab puts it
there, so a reload or a copied link opens the same tab.

The page shows your movies as soon as they are read; Find lists what each
of its scene reads found while they come in (three at a time), and its
piles once all are in. What they found is kept while the page is open:
**Read again** reads everything again.

The two switches for Stash's own pages (**Keep the name Groups**, **Turn
off the C key**) are kept in the browser tab for ten minutes, so pages
opened meanwhile ask Stash nothing; after changing one on the Settings tab
(or in Settings > Plugins), the next page you open uses it.

Insights' Actions tab can show Find's to-do counts (movies ready to make,
needing a pick, not scanned yet, and your movies missing details) and
start the scan or make the ready movies in the background, as Find would.

## Find

Find is one card with three steps, **1 Scan**, **2 Review**, **3 Done**,
and one main button for the next thing to do. Below it, every movie found
in your scenes (from movie links and file names like "Movie - Scene 3"),
with filters: **Ready**, **Needs a pick**, **Not found**, **Not
scanned**, and **Adds to a movie** and **Whole movies**.

1. **Scan.** Looks every movie up: the links on its scenes with your movie
   scrapers (Adult Empire and others), ThePornDB, then a search by name. It
   runs as a Stash task, so you can close the browser; Stop is right there.
   It only reads: nothing is made. Every Scan button first opens a short
   sheet saying how many movies will be looked up; the scan starts from its
   button. Movies scanned in the last 14 days are skipped; **Scan again…**
   asks every one. The same scan can start without
   the page: the task **Scan for movies** (Settings > Tasks, a schedule, or
   Tasks Toolkit) works out the list on the server.
2. **Review.** What the scan found, in piles:
   - **Ready to make in one go**: found through a link, ThePornDB, or a
     clear match by name. **Make…** lists them with a tick each (untick
     any) and the options:
     - Fill empty studio, date and director on the scenes.
     - Add the movie's tags to its scenes.
     - Scrape each scene (ThePornDB): title, description, performers,
       tags. Only adds, never removes.
     - Add studios your Stash doesn't have yet.

     Then **Run in the background** (a Stash task; it keeps going if you
     close the browser) or **Make here** (closing the tab stops it).
   - **Need a pick**: the search found a few that are close. **Review**
     opens them below; click the right one (the whole card, or focus it and
     press Enter or Space; its title still opens the movie's page on the
     site). What you picked shows in the bar at the bottom, with Undo.
   - **Not found**: made anyway, a movie gets only its title and links.
   - **Not scanned yet**: new movies, or a scan that was stopped.
3. **Done.** What is next: chapters for whole-movie files, and filling in
   the movies you have.

Three jobs run in the background, one at a time: the scan (it only reads),
making the ready movies and filling in your movies (they write; History can
undo them). A movie keeps the pile the scan put it in until you pick or look
it up again. You can still tick movies in the list and press **Make n
ticked…**.

With Tags Toolkit installed, tags it made (its group and category tags) and
tags parked under its "Unused" tag are never added, so a match does not
undo a clean-up. A movie's details say which were left out ("2 left out
(parked in Tags Toolkit)"). Tags a scene already has stay.

## By folder

Pick a folder of your library (type words of its path, or a path) and
Movies Toolkit looks up the movies its scenes may be, the way Find does:
the movie links on them with your movie scrapers, ThePornDB, then a search
by name.

- Scenes with a movie link or "Movie - Scene 3" in their names are the
  movies Find has (making one takes all its scenes, also those elsewhere).
- A whole-movie-length file is a movie named by its file.
- The other files of a movie's own folder ("Movie Title/01.mp4",
  "Scene 2.mp4") are one movie named after the folder. A performer's pack,
  a studio's folder of unnumbered clips, or one lone clip is not.

**Look up** asks them one at a time in the tab (closing it stops them), with
Stop; it only reads, and what was looked up before shows at once. The piles
are Find's: found, needs a pick, not found, made already. **Make the movies
found…** opens Find's sheet: you see each one and untick any, then run it
here or in the background. History can undo it. **Also the folders in it**
takes every scene below the folder.

## Your movies

Every movie, with what it is missing. Select some and press **Fill in…**.
Nothing you set is replaced. Open a movie to look it up, pick a match,
paste a link, or change the scene order.

## Chapters

Chapters mark where each scene starts in a full-movie file. They are this
plugin's own list (kept in the scene's custom field, see below), not the
chapters inside the video file: those are Markers Toolkit's **File
chapters**, which it can import as markers.

On the **Chapters** tab, **Find chapters** looks up all your full-movie
files. Adult Empire gives exact scene times. ThePornDB gives markers or
scene lengths (estimated). Review each one: **Save**, **Skip**, or **Check
while watching**. Nothing is saved until you say so.

While watching:

- **C** adds a chapter where you are.
- **Shift+C** removes the one you are in.
- Click a pin to jump there. Right-click a pin to remove it.

The keys do nothing while you type in a box, with Ctrl, Alt or Cmd held,
or while another plugin's panel has the keyboard; holding C adds one
chapter, not one per repeat. The switch **C adds a chapter while watching** on the Settings tab (in
Settings > Plugins > Movies Toolkit: **Turn off the C key**) switches them off.

The chapter list sits beside the player. Changes save by themselves; one
that could not be saved says so in a red message ("Not saved: ...") and
its "Added ..." line goes. In
fullscreen, where the list is hidden, a short notice says what changed,
with **Undo**.

Chapters are kept in each scene's **chapters** custom field, not as
markers, so Stash makes no previews for them. Versions before 1.1 saved
them as markers tagged `[Chapter]`: the Chapters tab then offers **Move
them**, which copies them into the field and deletes those markers (undo
is in History). The chapter list beside the player shows them too, and
its first change moves that scene's ones the same way, logged in History
first (with their tags and end times). A `[Chapter]` marker you gave
other tags is yours: it is never moved or deleted.

## A movie's page

Shows how many scenes you have, which are missing, and the total time.
**Play all** plays the scenes in order.

## History

Every change is logged in History, and each entry says what it did ("2 movies
made, 5 scenes changed", "chapters added to 3 scenes"). Saves and deletes
are logged before they are written; chapter edits in the list beside the
player are logged a few seconds after the last one (a log that fails says
so in a red message). **Undo** puts things back: click it, then **Click
again to undo**. It only takes back what is still as the change left it:
anything you changed since stays and is named, a movie it made stays while
other scenes or movies are in it, and parts of an entry from an older
version that does not say what it wrote are left (and named). A run's end card and
a saved scene order carry the same Undo. Added covers stay (Stash can't
clear a cover). The last 40 changes are kept.

## Settings

The last tab, with the cog (`?tab=sources`). At its top the plugin's own
settings, saved as soon as they change (the same values as Stash's Settings
> Plugins > Movies Toolkit): the **ThePornDB API key** (a saved key is never
shown: the box says it is saved, and a key typed there replaces it),
**Call Groups "Movies"** and **C adds a chapter while watching**. Then the
default options for making movies (they were behind the Settings button in
the page's header, which is gone). Then what the plugin looks movies up
with, read-only: the server part (its
version, and whether it answers), ThePornDB (whether a key is set and
whose; the key is never shown), Adult Empire, IAFD and data18, and the
movie scrapers your Stash has with the sites each one reads.

## Long files and missing covers

Use **Search again** to refresh a previous result. A long runtime alone does not establish a complete movie. Check the published runtime, cast and edition before grouping a likely excerpt. A matching fingerprint duration alone is insufficient. Search also tries spelling variants and, when available, the release year on IAFD. Confirm suggestions found after removing a performer prefix. If Stash rejects a cover as a non-image, only that side is skipped.
