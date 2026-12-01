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

The check uses only the `exports` field in `package.json` to find browser entrypoints, including dependency subpaths. The target package must declare `exports`, and dependency releases without that field are reported as unverified. The check follows JavaScript files from the target package’s browser entrypoint, reads named imports and static namespace reads, and checks ES module exports, including local wildcard re-exports.

The private API check handles direct calls to the `lock` and `unlock` bindings from the WordPress private API opt-in, including bindings imported from a local `lock-unlock` module. It reads static property access and object destructuring directly on `unlock()` when its argument is a named `privateApis` import or a `privateApis` property on a namespace import. It compares those names with the keys in the second argument of a single `lock()` call reachable from the dependency’s entry point. That argument must be an object literal or a local variable initialized with one. The checker assumes both calls refer to the same object and reports unsupported usage, such as a conditional namespace fallback, or ambiguous registrations as `unverified`.

## Check all bundled WordPress packages

```sh
npm run package-compatibility -- --all-bundled --report-dir ./bundled-peer-ranges
```

The command reads the bundle list from the checkout’s `@wordpress/dependency-extraction-webpack-plugin` and runs the single-package check for the latest stable release of each WordPress package in that list. The checks share an npm cache. With `--report-dir`, each completed check writes its own JSON report, such as `dataviews.json`. The command prints errors and continues checking the remaining packages.

Exit status `0` means the reported dependencies have verified minimums. A scan with no reported dependencies can also exit with `0`. Status `1` means a dependency has no passing release and all its checked releases failed. Status `2` means a dependency is unverified or a scan error occurred, and it takes precedence over status `1`.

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

## Development

Run `npm run typecheck -- tools/package-compatibility/tsconfig.json` and `npm run test:unit -- tools/package-compatibility --project=node` from the repository root.

### Code map

- `index.ts` parses the command-line arguments. `lib/cli.ts` creates the npm artifact store and handles JSON output and exit codes.
- `lib/peer-ranges.ts` selects dependencies and turns release checks into peer ranges. `lib/release-checks.ts` compares the required exports with each stable release.
- `lib/analysis/` resolves browser entrypoints and reads the imports and exports from JavaScript.
- `lib/dependency-extraction.ts` reads the dependency extractor’s bundle list. `lib/bundled-packages.ts` runs the peer-range check for each package on that list. `lib/npm-artifacts.ts` reads registry metadata and extracts package archives.
