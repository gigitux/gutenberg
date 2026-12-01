import { log as writeLine } from 'node:console';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { readDependencyExtraction } from './dependency-extraction.ts';
import { createArtifactStore } from './npm-artifacts.ts';
import { checkPeerRanges } from './peer-ranges.ts';
import type { PackageReport, PackageVersion } from './peer-ranges.ts';

export async function runPeerCheck( {
	target,
	dependencies,
	cache,
	reportPath,
}: {
	target: PackageVersion;
	dependencies: string[];
	cache?: string;
	reportPath?: string;
} ): Promise< 0 | 1 | 2 > {
	const scratch = mkdtempSync(
		join( tmpdir(), 'wp-package-compatibility-' )
	);
	try {
		const store = createArtifactStore(
			cache ? resolve( cache ) : join( scratch, 'cache' ),
			scratch
		);
		const bundledRequests = await readDependencyExtraction( store );
		const report = await checkPeerRanges( store, target, dependencies, {
			bundledRequests,
		} );
		printPeerReport( report );
		if ( reportPath ) {
			writeFileSync(
				reportPath,
				JSON.stringify( report, null, '\t' ) + '\n'
			);
		}
		return getExitCode( report );
	} finally {
		rmSync( scratch, { recursive: true, force: true } );
	}
}

function printPeerReport( report: PackageReport ) {
	writeLine(
		report.version ? `${ report.name }@${ report.version }` : report.name
	);
	for ( const dependency of report.dependencies ) {
		const details = dependency.minimumVerified
			? `oldest verified ${ dependency.minimumVerified }, suggested peer range ${ dependency.suggestedPeerRange }`
			: dependency.status;
		writeLine( `${ dependency.name }: ${ details }.` );
		if ( dependency.reason ) {
			writeLine( `  ${ dependency.reason }` );
		}
	}
}

function getExitCode( report: PackageReport ): 0 | 1 | 2 {
	if (
		report.dependencies.some( ( entry ) => entry.status === 'unverified' )
	) {
		return 2;
	}
	return report.dependencies.some(
		( entry ) => entry.status === 'incompatible'
	)
		? 1
		: 0;
}
