# WordPress Package Compatibility

Internal Gutenberg tooling for inspecting compatibility between bundled WordPress packages and the dependencies WordPress provides.

The npm artifact store reads registry metadata and extracts an exact package version into a caller-provided temporary directory. It checks the archive origin, integrity metadata, and the extracted manifest. The npm cache can be shared across scans.
