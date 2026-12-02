# WordPress Package Compatibility

Internal Gutenberg tooling for inspecting compatibility between bundled WordPress packages and the dependencies WordPress provides.

The npm artifact store reads registry metadata and extracts an exact package version into a caller-provided temporary directory. It checks the archive origin, integrity metadata, and the extracted manifest. The npm cache can be shared across scans.

The command-line runner accepts an exact WordPress package version or scans the latest stable version of each bundled package. It handles caching, report files, and exit codes. The single-package check is passed to the runner so the command-line behavior can be exercised independently of the analysis rules.

The consumer scanner walks reachable JavaScript modules and records external package requests. It caches the outgoing requests for each file, so retrying the scan with a different source allowlist can reuse the parsed modules. Each release check receives the consumer requirements and a lookup for the provider’s browser entrypoint. The range summary groups consecutive passing releases and preserves gaps when a version fails or cannot be verified.

Run `npm run test:unit -- tools/package-compatibility --project=node` and `npm run typecheck -- tools/package-compatibility/tsconfig.json` from the repository root.
