import { error as writeError, log as writeLine } from 'node:console';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { checkBundledPeerRanges } from './bundled-packages.ts';
import type {
	BundledPackageReport,
	BundledReport,
} from './bundled-packages.ts';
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
	target?: PackageVersion;
	dependencies: string[];
	cache?: string;
	reportPath?: string;
} ): Promise< 0 | 1 | 2 > {
	const scratch = mkdtempSync( join( tmpdir(), 'wp-asset-compatibility-' ) );
	try {
		const store = createArtifactStore(
			cache ? resolve( cache ) : join( scratch, 'cache' ),
			scratch
		);
		let report: PackageReport | BundledReport;
		if ( target ) {
			const { bundledRequests } = await readDependencyExtraction( store );
			report = await checkPeerRanges( store, target, dependencies, {
				bundledRequests,
			} );
			printPeerReport( report );
		} else {
			report = await checkBundledPeerRanges(
				store,
				dependencies,
				printPeerReport
			);
			if ( report.unmatchedDependencies.length ) {
				writeError(
					`No results for ${ report.unmatchedDependencies.join( ', ' ) }.`
				);
			}
		}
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

function printPeerReport( report: BundledPackageReport ) {
	writeLine(
		report.version ? `${ report.name }@${ report.version }` : report.name
	);
	if ( 'error' in report && report.error ) {
		writeLine( `  Unverified. ${ report.error }` );
	}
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

function getExitCode( report: PackageReport | BundledReport ): 0 | 1 | 2 {
	if ( 'packages' in report && report.unmatchedDependencies.length ) {
		return 2;
	}
	const packages = 'packages' in report ? report.packages : [ report ];
	const results = packages.flatMap( ( entry ) => entry.dependencies );
	if (
		packages.some( ( entry ) => 'error' in entry && entry.error ) ||
		results.some( ( entry ) => entry.status === 'unverified' )
	) {
		return 2;
	}
	return results.some( ( entry ) => entry.status === 'incompatible' ) ? 1 : 0;
}
