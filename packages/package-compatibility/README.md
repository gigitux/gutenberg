# WordPress Package Compatibility

Find the oldest published versions of the WordPress packages a bundle expects WordPress to provide. Use the results to choose and review its `peerDependencies` ranges.

## Check a bundled package

```sh
pnpm add -D @wordpress/package-compatibility
pnpm exec wp-package-compatibility --package @wordpress/dataviews@22.1.0
```

The command reads the package’s published JavaScript and checks declared `@wordpress/*` dependencies, optional dependencies, and peer dependencies that it imports as externals under the latest stable dependency extractor’s default script rules. It compares required exports with the browser entrypoints of stable npm releases, oldest first. The output shows the oldest verified version and a suggested peer range. The range includes the published releases that passed and skips failures and unverified releases.

To check one dependency and see the evidence for each release:

```sh
pnpm exec wp-package-compatibility \
	--package @wordpress/dataviews@22.1.0 \
	--dependency @wordpress/components \
	--cache ./compatibility-cache \
	--report ./peer-ranges.json
```

The cache reuses npm version listings and package archives across runs and downloads missing entries. Use a new cache directory to pick up new releases. The report lists the required exports, the package’s declared ranges, and why individual versions failed or could not be checked.

The check covers statically resolvable imports from the bundled package’s main browser entry. For private APIs, it compares members read after `unlock()` with the keys the dependency registers through `lock()`. The JSON report lists the required private members and any release that lacks them. Dynamic uses or registrations are unverified, as are private API opt-in, allowlist, and shared registry compatibility.

When an older release cannot be checked, the result still identifies the oldest verified version and marks the minimum as unverified. Extracted imports whose required exports are unknown are reported as unverified. The suggested ranges describe API availability. Behavior, type signatures, and transitive compatibility need separate verification.

Exit status `0` means the checks completed with verified results. Status `1` indicates an incompatibility. Status `2` indicates an unverified result or an error.

## Development

Run the TypeScript entry point directly from the Gutenberg checkout.

```sh
node packages/package-compatibility/index.ts --help
```

`npm pack --workspace @wordpress/package-compatibility` compiles the CLI and packages the JavaScript executable from `build/`.

### Code map

- `index.ts` parses the command-line arguments. `lib/cli.ts` creates the npm artifact store and handles JSON output and exit codes.
- `lib/peer-ranges.ts` selects dependencies and turns release checks into peer ranges. `lib/release-checks.ts` compares the required exports with each stable release.
- `lib/analysis/` resolves browser entrypoints and reads the imports, exports, and private API members from JavaScript.
- `lib/dependency-extraction.ts` reads the dependency extractor’s bundle list. `lib/npm-artifacts.ts` reads registry metadata and extracts package archives.
