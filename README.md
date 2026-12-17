# Movies Toolkit for Stash

[![Plugin checks](https://github.com/NewLouwa/stash-movies-toolkit/actions/workflows/tests.yml/badge.svg)](https://github.com/NewLouwa/stash-movies-toolkit/actions/workflows/tests.yml) · [MIT](LICENSE) · [Releases](https://github.com/NewLouwa/stash-movies-toolkit/releases)

English · [Français](fr/README.md)

Find the movies behind your scenes, compare editions, check which files belong together and fill gaps in existing Stash groups. Open **Movies Toolkit** in the top bar. **Movies** opens the native Stash library at `/groups`.

[User guide](docs/usage.md) · [Installation and testing](docs/technique.md) · [Plugin reference](plugins/Movies/README.md)

English is the default. Choose **Français** in the header to switch the interface in this browser.

## Install in Stash

1. In **Settings → Plugins**, add a plugin source named **Movies Toolkit**. Use a separate local path such as `movies-public` and paste this URL.

   ```text
   https://raw.githubusercontent.com/NewLouwa/stash-movies-toolkit/main/index.yml
   ```

2. Refresh the source, install **Movies Toolkit**, reload plugins and refresh the browser.
3. Open **Movies Toolkit** or visit `/movies?tab=full`. Check the server status. Choose **Settings** for optional metadata sources.

**Requirements** — Stash with Python 3 available as `python` in the Stash runtime. The plugin uses the Python standard library. Inventory, chapter navigation and tagging work without an API key. Movie Splitter is a separate optional service, excluded from this package. Its controls appear only when the adapter responds.

**Already using Movies?** Back up the database, configuration and plugin directory first. The original and this edition share the ID `Movies`. Use one installation only. [Migration, provider setup and troubleshooting](docs/installation.md) · [Release notes](CHANGELOG.md)

## Find full movies

Open **To do** and scan the library. Resume a review in **In progress** or find finished exports in **Completed**.

![Library inventory with status filters](docs/images/films.png)

## Identify by folder

Search for a folder name or path. Compare the proposed edition and its cast with the local files before confirming.

![Folder search using fictional titles](docs/images/dossiers.png)

## Fill missing details

Open **Complete** to find incomplete records. Compare sources and select individual fields and covers.

![Incomplete records](docs/images/completer.png)

## Review warnings

**Audit** separates identity conflicts from missing fields. An edition can be correct and still lack a back cover.

![Audit with identification warnings](docs/images/audit.png)

The [screenshot script](scripts/capture_ui.py) uses fictional fixtures only.

## Licensing and distribution

An independent MIT-licensed edition of **Movies Toolkit by allisless0**.
Based on [the original Stash Plugins project](https://gitlab.com/allisless0/stash-plugins/-/tree/603c471dc652bf638d08f50593c55493da80d27e/plugins/Movies)
version 1.11.1. The original authors retain their copyright. See [LICENSE](LICENSE).
