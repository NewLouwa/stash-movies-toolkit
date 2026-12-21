# Installation and migration

[Français](../fr/docs/installation.md) · [Install from the catalog](../README.md#install-in-stash) · [Guide](usage.md)

## First launch

Use a separate local source path such as `stash-plugins`. Stash reads the index and verifies the ZIP. Test target: official Stash v0.32.1 container. Run `python --version` in the same environment as Stash. The engine has no extra Python dependencies. A browser refresh loads the interface after plugin reload.

The first-use panel reports the engine version, Python and configured sources. It does not test credentials with an external request. Dismiss it with **Got it**. Reopen **Settings** to check it later. Language and dismissal are per browser.

## Existing installations

- Stop plugin tasks and back up the Stash database, configuration and the entire Movies folder, including hidden files. Keep this backup outside the plugin tree.
- From 1.x including 1.24.0, record your settings and schedules. Uninstall `Movies`, install `MoviesToolkit` and configure it again. The ID change prevents an in-place update. Caches and plugin history are not transferred. For subsequent 2.x releases, update on the same source.
- If migrating from another Movies edition, note the source and settings. Move the old folder outside the plugins tree before enabling this one. Do not keep two Movies manifests active. Preserve any original history separately. Avoid mixing caches or repair logs from incompatible versions.
- Reload plugins, refresh and verify one shortcut, the expected version and the group count. Preview a known match before a batch update. If rollback is necessary, stop tasks, restore the previous plugin and settings, then reload. A plugin rollback does not reverse library edits.

## Providers and privacy

| Feature | Configuration |
|---|---|
| Inventory, tags, chapters, local audit | No external account |
| Title search | Built-in Adult DVD Marketplace lookup, subject to availability |
| Movies and scenes | Configure ThePornDB as a stash-box or set its key in plugin settings |
| Fingerprint matching | Configure StashDB or ThePornDB stash-box credentials in Stash |
| Adult Empire, IAFD, data18, Adult Film Database | Install the appropriate group scraper and its dependencies |
| Split review and export | Separate administrator-managed Movie Splitter service |

Search providers receive titles or links. Opening an eligible probable scene-based result can send file fingerprints to configured providers. Remote artwork can cause network requests. Review every proposed edition. An exact title alone does not establish a match.

## Troubleshooting

**No shortcut** — Refresh the browser and try `/movies?tab=full`. Check the shortcut placement in Settings and the plugin enablement in Stash.

**Server check fails** — Check the Stash logs, the Python executable and access to the plugin directory. Reload plugins after changing the runtime.

**No split controls** — Inventory remains usable without the adapter. If installed, check the adapter path and permissions in the [technical guide](technique.md).

**Missing sources** — Verify the scraper or stash-box configuration and reload. Do not send real API keys, personal screenshots or library exports in issues.

## ZIP fallback and source changes

Stop plugin tasks and back up configuration, settings and the entire plugin directory including hidden files before switching sources. Updates replace local code. Keep only one active copy of `MoviesToolkit`. If switching from another source, move the previous directory outside the plugins tree before installing from Stash-Plugins. Check settings and schedules after migration.

If the catalog is unavailable, obtain the plugin ZIP from [releases](https://github.com/NewLouwa/stash-movies-toolkit/releases). Check its SHA-256 against the matching catalog version. Extract the `MoviesToolkit` directory under the plugins folder. Verify `MoviesToolkit/MoviesToolkit.yml`, reload plugins and refresh the browser. Manual installations require manual updates.

## Optional splitting

Movie Splitter runs separately. Keep the existing service and its data outside the plugin. Check that Stash can run `<Stash config>/mediaindexer/toolkit.py`, read the videos and invoke FFmpeg and FFprobe. Configure a separate output directory and test the player before exporting. The ZIP excludes this service and its credentials.

## Docker

Run `python scripts/smoke_local_docker.py PATH_TO_2_0_CATALOG` at the repository root with Docker and the 2.0.0 index and ZIP in the supplied directory. The disposable container has no external network access or host mounts. It tests a native update, settings, the Done file, uninstall and reinstall against a loopback catalog.
