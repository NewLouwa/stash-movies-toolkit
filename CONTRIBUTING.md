[Français](fr/CONTRIBUTING.md)

# Contributing

Start from main and keep changes scoped to Movies Toolkit. Follow the [test guide](docs/technique.md) and include a regression test for a bug fix. Use English and French for interface strings. Keep labels separate from stored keys and metadata. Never commit private library data, provider keys or identifiable screenshots. Use fictional fixtures.

For a release, bump the version in the manifest, runtime and fixtures. Commit the source, run `python scripts/build_movies.py .`, commit the resulting index and archive, and run `python scripts/check_release.py`. Tag the package commit as `vX.Y.Z`. The release workflow verifies the committed catalog and publishes the ZIP and index from the same revision.
