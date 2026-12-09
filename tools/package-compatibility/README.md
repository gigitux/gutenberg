# WordPress Package Compatibility

Find the oldest published versions of the WordPress packages a bundle expects WordPress to provide. Use the results to choose and review its `peerDependencies` ranges.

## Check a bundled package

```sh
npm run package-compatibility -- --package @wordpress/dataviews@22.1.0
```

The command reads the package’s published JavaScript and checks all declared `@wordpress/*` dependencies, optional dependencies, and peer dependencies that it imports as externals under the checkout’s default script extraction rules. It compares required exports with the browser entrypoints of stable npm releases, oldest first. The output shows the oldest verified version and a suggested peer range. The range includes the published releases that passed and skips failures and unverified releases.

Use `--report` to save the evidence for each release and `--cache` to reuse npm data across runs.

```sh
npm run package-compatibility -- \
	--package @wordpress/dataviews@22.1.0 \
	--cache ./compatibility-cache \
	--report ./peer-ranges.json
```

The cache reuses npm version listings and package archives across runs and downloads missing entries. Use a new cache directory to pick up new releases. The report lists the required exports, the package’s declared ranges, and why individual versions failed or could not be checked.

In each dependency’s JSON report, `requires[].requiredPublicExports` lists public names the bundle needs from that import path, and `requires[].requiredPrivateMembers` lists keys it reads through `unlock()`. The `checked` array records whether each provider release satisfies those requirements.

## Compatibility rules

The checker reads the bundle's published JavaScript to identify which APIs it uses. For each stable dependency release, it resolves the requested browser entrypoint through the package's `exports` field and applies the rules below. A missing JavaScript entrypoint fails the release check. A dependency release whose manifest lacks `exports` is unverified.

| Rule | What the bundle uses | What the dependency must provide | Examples |
| --- | --- | --- | --- |
| [Public export](./lib/rules/public-export.ts) | A named or default export from a package or subpath | A matching ES module export at that entrypoint | [Public export fixtures](./test/fixtures/rules/public-export.ts) |
| [Private member](./lib/rules/private-member.ts) | A named member read from the result of `unlock( privateApis )` | A matching member in a reachable WordPress private API registration | [Private member fixtures](./test/fixtures/rules/private-member.ts) |

### Public export

For `import { Button as Control } from '@wordpress/components'`, the required name is `Button`. The checker also follows local wildcard re-exports and reads from namespace imports, including through local constant aliases. A direct guard such as `if ( ui.Button ) { ui['Button'](); }` makes that read optional. A computed key such as `ui[ name ]` leaves the dependency unverified. A provider with an inspectable entrypoint that lacks a required name fails.

### Private member

For `unlock( controls ).Badge`, the checker follows the bindings of `controls` and `unlock` to identify the dependency and the WordPress private API operation. It handles static property access and direct object destructuring from the call. A literal key such as `['Badge']` identifies the same member in a registration, a property read, or a destructuring pattern. For a provider to pass, a single reachable `lock()` call must register the required names in an object literal or a local variable initialized with one. A known registration missing `Badge` fails. Multiple registrations, computed member names, and conditional private API fallbacks can leave the result unverified. The check follows renamed imports and local constant aliases for the WordPress operations. It assumes the bundle and provider use the same private API object.

When an older release cannot be checked, the result still identifies the oldest verified version and marks the minimum as unverified. Extracted imports whose required exports are unknown are reported as unverified. The suggested ranges describe API availability. Behavior, type signatures, and transitive compatibility need separate verification.

## Check all bundled WordPress packages

```sh
npm run package-compatibility -- --all-bundled --report-dir ./bundled-peer-ranges
```

The command reads the bundle list from the checkout’s `@wordpress/dependency-extraction-webpack-plugin` and runs the single-package check for the latest stable release of each WordPress package in that list. The checks share an npm cache. With `--report-dir`, each completed check writes its own JSON report, such as `dataviews.json`. The command prints errors and continues checking the remaining packages.

Exit status `0` means the checks completed with verified results. Status `1` indicates an incompatibility. Status `2` indicates an unverified result or an error.

## Verify peer ranges in a pull request

```sh
npm run build
npm run package-compatibility -- --check-peers packages/dataviews --check-peers packages/components --report ./peer-checks.json
```

Pass each changed package directory once. The check reads the optional WordPress peer ranges from the workspace manifests and uses the checkout's extraction rules. For a changed consumer, it checks published stable releases in each declared range. For a changed provider, it checks the workspace consumer and the consumer's highest stable release and `wp-6.9` release, when available, against the new provider build. A provider regression requires evidence that the latest published provider supplied the missing API.

The pull request workflow runs this check after building. With `--max-releases 30`, it checks the oldest published release in each semver range segment and fills the remaining slots with the newest releases. It reports any versions skipped by the limit. Omit the limit to check every published stable release in the range.

Confirmed incompatibilities fail the check. Incomplete scans, including extracted dependencies with no declared WordPress peer range, produce warnings. The JSON report records the checked releases and findings. The workflow also runs `npm run lint:peer-ranges` to flag when a range excludes a current or upcoming workspace version. If you drop support for released peer versions, document the change in the consumer's changelog.

## Skip specific files

Both scan modes read [allowlist.json](./allowlist.json) from this workspace. Each entry gives the package name, the path from the package root to a file in `src/`, and the reason to skip it. Paths use forward slashes and match exactly against the published JavaScript file's adjacent `.map` file.

```json
[
	{
		"package": "@wordpress/ui",
		"relativePath": "src/utils/theme-provider.ts",
		"reason": "The ThemeProvider fallback accepts either the public export or a private API."
	}
]
```

The scanner skips an emitted file when its source map points to one source file and that source is on the allowlist. It scans files with missing, unreadable, or multi-source maps as usual. The skip also excludes files reached only through the skipped file. The console and the JSON report list the source path, emitted file, and reason. Peer ranges and the exit status reflect the files scanned.

The scanner reviews entries for the package version being checked. An entry is stale if no scanned file maps to it, or if restoring that source introduces no import analysis errors and the checker can inspect the newest stable releases for any added or changed import requirements. Missing exports count as a result the checker can report. Stale entries appear in the report under `staleAllowlist` and cause exit status `2`.

## What the static check can miss

A `pass` means the analyzer found the required export names and any private API keys it identified in the selected JavaScript entrypoints. Look up the exact release in the report’s `checked` list. A dependency can have a `verified` summary even if other releases fail or are unverified. If a release older than the first passing one is unverified, the report still shows `minimumVerified` and marks the minimum as unverified.

-   **Other entrypoints and builds.** The scan starts at the target package’s root browser export and follows reachable local JavaScript. An application can use a separate entrypoint such as `@wordpress/dataviews/wp`, select a different export condition in Node or Webpack, or change which imports are external with custom build settings. Dependency subpaths are checked when the scanned JavaScript imports them.
-   **Dependencies outside the scan.** The checker looks for declared, external `@wordpress/*` imports. Undeclared packages, packages on the checkout’s bundle list, transitive dependencies, non-WordPress packages such as React, and direct references to globals such as `window.wp` can still break. A re-export can have the expected name while its upstream provider fails to load.
-   **Installation and version resolution.** The report records existing declared and peer ranges. A package manager can reject a compatible pair because of a peer range or select a different copy through hoisting, a lockfile, or a resolver override. The scan compares against stable published releases individually, so a suggested range gives evidence about the releases scanned.
-   **WordPress registration and loading.** The export can exist in the npm package while the deployed site supplies a different build or provider. Missing or conflicting script handles, script module registrations, globals, generated asset dependencies, and load order can prevent startup. For example, an unregistered `wp-ui` or `wp-theme` handle can stop a bundle from loading.
-   **Private API opt-in and registration.** A passing key check can miss an opt-in rejected by the allowlist or a consent mismatch, a `lock()` call that never runs, or a lock on an object other than the `privateApis` export the consumer unlocks. The same key can also hold a different value in another release.
-   **Duplicate package copies.** Two copies can expose identical names while maintaining separate React contexts, stores, registries, symbols, or private API locks. This can break settings rendered with two copies of WordPress UI or cause an unlock to fail across copies of `@wordpress/private-apis`.
-   **API signatures and behavior.** The scan checks names in JavaScript. It leaves TypeScript declarations, arguments, return values, side effects, and fallback behavior to consumer tests. For example, an older boot package can export `initSinglePage` and ignore `initModules`, or a core-data release can export the same functions while using a different REST preload key.
-   **Runtime and assets.** The checker reads the published files without running them in WordPress or a browser. Errors during module evaluation, CommonJS shims that fail in script modules, browser or PHP compatibility, and missing or incompatible stylesheets, JSON, SVG, or WebAssembly assets can still break the application.

Some limitations surface as `unverified` results. A tracked dependency can be unverified when its required exports are unclear, such as with a side-effect-only import, a namespace passed around as an object, or a literal `require()` or `import()` of an external package. An opaque CommonJS export, an unresolved wildcard re-export, or a missing or ambiguous private API lock can also leave a release unverified. A computed module request can stop the package scan with an error.

Use the report alongside builds and runtime tests of the exact consumer and WordPress versions you support. [Testing published packages across WordPress versions](/docs/contributors/code/package-runtime-compatibility.md)

The [WooCommerce and Jetpack fixtures](./test/fixtures/README.md) pair the static report with runtime outcomes for published compatibility incidents.

## Development

Run `npm run typecheck -- tools/package-compatibility/tsconfig.json` and `npm run test:unit -- tools/package-compatibility --project=node` from the repository root.

### Add a rule

1. Describe the consumer requirement and provider evidence in [the report types](./lib/report.ts) and [the rule types](./lib/compatibility.ts). Use the exported name and package request as the identity across releases. Local aliases and compiler symbols belong to the analysis of a single artifact.
2. Teach [the import visitor](./lib/analysis/import-visitor.ts) to emit the new kind of use. If the check needs new provider evidence, expose it through `ProviderEntrypoint` and implement its lookup in [the provider analyzer](./lib/analysis/provider.ts). Another syntax for an existing use can emit the existing kind.
3. Define a `ReleaseRule` in `lib/rules/` and register it by kind in [the rule registry](./lib/rules/index.ts). Its `field` identifies where the report stores required names. Its `check` function compares those names against the entrypoint facts. Return `fail` for a known incompatibility and `unverified` when the available evidence cannot settle the check.
4. Add a fixture in `test/fixtures/rules/` with the consumer code, provider files, and expected verdict for each example release. Cover a passing release, a known incompatibility, and a case the checker cannot verify. Register the fixture in [the peer-range tests](./test/peer-ranges.test.ts) and link it from the table above. Type checking flags a registered rule that lacks a fixture.

The import scanner keeps one project for the consumer and caches each visited file's outgoing imports and API uses. Allowlist trials walk those cached imports with a different set of skipped files. During a dependency release check, the rules share a provider project and load evidence for each requested entrypoint on demand. A provider inspected by an allowlist trial is reused when the full scan reaches that release.

### Code map

- `index.ts` connects the CLI to the peer-range checker. `lib/cli.ts` parses the arguments, creates the npm artifact store and handles JSON output and exit codes.
- `lib/peer-ranges.ts` selects dependencies and turns release checks into peer ranges. `lib/release-checks.ts` runs the registered rules against each stable release.
- [Consumer requirements](./lib/analysis/consumer-requirements.ts) collects API uses from the bundle. [Public exports](./lib/analysis/public-exports.ts) reads the names a provider entrypoint exposes.
- `lib/analysis/dependency-extraction.ts` reads the dependency extractor’s bundle list. `lib/bundled-packages.ts` runs the peer-range check for each package on that list. `lib/npm-artifacts.ts` reads registry metadata and extracts package archives.
