# WordPress Package Compatibility

Internal Gutenberg tooling for inspecting compatibility between bundled WordPress packages and the dependencies WordPress provides.

The npm artifact store reads registry metadata and extracts an exact package version into a caller-provided temporary directory. It checks the archive origin, integrity metadata, and the extracted manifest. The npm cache can be shared across scans.

The command-line runner accepts an exact WordPress package version or scans the latest stable version of each bundled package. It handles caching, report files, and exit codes. The single-package check is passed to the runner so the command-line behavior can be exercised independently of the analysis rules.
