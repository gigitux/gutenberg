# Changelog

## Unreleased

### New Features

Find the oldest verified versions of extracted `@wordpress/*` dependencies for a bundled npm package and suggest peer dependency ranges.

Read namespace imports, package subpaths, wildcard re-exports, and CommonJS exports.

Check statically identifiable private API members when suggesting peer dependency ranges.

Validate declared WordPress peer dependency ranges against published releases using a local package build.

Limit compatibility checks to the newest stable releases per dependency with `--max-releases`.
