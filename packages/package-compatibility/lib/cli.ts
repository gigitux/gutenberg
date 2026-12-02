import { log as writeLine, warn as writeWarning } from 'node:console';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { isWordPressPackageName } from './analysis/module-resolution.ts';
import { readDependencyExtraction } from './dependency-extraction.ts';
import { createArtifactStore } from './npm-artifacts.ts';
import type { ArtifactStore, Manifest } from './npm-artifacts.ts';
import { analyzePeerRanges, checkPeerRanges } from './peer-ranges.ts';
import type { PackageReport, PackageVersion } from './peer-ranges.ts';

export async function runPeerCheck( {
	target,
	dependencies,
	cache,
	reportPath,
	maxReleases,
}: {
	target: PackageVersion;
	dependencies: string[];
	cache?: string;
	reportPath?: string;
	maxReleases?: number;
} ): Promise< 0 | 1 | 2 > {
	return withArtifactStore( cache, async ( store ) => {
		const bundledRequests = await readDependencyExtraction( store );
		printReleaseLimit( maxReleases );
		const report = await checkPeerRanges( store, target, dependencies, {
			bundledRequests,
			maxReleases,
		} );
		printPeerReport( report );
		if ( reportPath ) {
			writeFileSync(
				reportPath,
				JSON.stringify( { ...report, maxReleases }, null, '\t' ) + '\n'
			);
		}
		return getExitCode( report );
	} );
}

export async function runDeclaredPeerChecks(
	directories: string[],
	{ cache, maxReleases }: { cache?: string; maxReleases?: number }
): Promise< 0 | 1 > {
	const artifacts = [ ...new Set( directories ) ]
		.map( readLocalArtifact )
		.filter(
			( { manifest } ) =>
				! manifest.private &&
				Object.keys( manifest.peerDependencies ?? {} ).some(
					isWordPressPackageName
				)
		);
	if ( ! artifacts.length ) {
		writeLine(
			'No published packages with WordPress peer dependencies to check.'
		);
		return 0;
	}

	return withArtifactStore( cache, async ( store ) => {
		const bundledRequests = await readDependencyExtraction( store );
		printReleaseLimit( maxReleases );
		let exitCode: 0 | 1 = 0;
		for ( const artifact of artifacts ) {
			const report = await analyzePeerRanges( store, artifact, [], {
				bundledRequests,
				checkDeclaredRanges: true,
				maxReleases,
			} );
			writeLine( `${ report.name }@${ report.version }` );
			if ( report.reason ) {
				writeWarning(
					`  Could not verify the package. ${ report.reason }`
				);
				continue;
			}
			if ( ! report.dependencies.length ) {
				writeLine(
					'  The main entry has no extracted imports of declared WordPress peers.'
				);
			}
			for ( const dependency of report.dependencies ) {
				const label = `  ${ dependency.name }@"${ dependency.existingPeerRange }"`;
				switch ( dependency.status ) {
					case 'incompatible':
						writeWarning(
							`${ label } is incompatible. ${ dependency.reason }`
						);
						exitCode = 1;
						break;
					case 'unverified':
						writeWarning(
							`${ label } is unverified. ${ dependency.reason }`
						);
						break;
					case 'verified':
						writeLine(
							`${ label } provides the required APIs in all ${ dependency.checked.length } stable releases checked.`
						);
						break;
				}
			}
		}
		return exitCode;
	} );
}

function printReleaseLimit( maxReleases?: number ) {
	if ( maxReleases !== undefined ) {
		writeLine(
			`Checking up to ${ maxReleases } of the newest stable releases per dependency.`
		);
	}
}

function readLocalArtifact( directory: string ) {
	const path = join( directory, 'package.json' );
	try {
		const manifest: Manifest = JSON.parse( readFileSync( path, 'utf8' ) );
		const peers = manifest?.peerDependencies;
		if (
			typeof manifest?.name !== 'string' ||
			typeof manifest.version !== 'string' ||
			( peers !== undefined &&
				( ! peers ||
					typeof peers !== 'object' ||
					Array.isArray( peers ) ||
					Object.values( peers ).some(
						( range ) => typeof range !== 'string'
					) ) )
		) {
			throw new Error(
				'Expected a package manifest with peer dependency ranges.'
			);
		}
		return { directory: resolve( directory ), manifest };
	} catch ( error ) {
		throw new Error(
			`Could not read ${ path }. ${ error instanceof Error ? error.message : String( error ) }`
		);
	}
}

async function withArtifactStore< T >(
	cache: string | undefined,
	run: ( store: ArtifactStore ) => Promise< T >
): Promise< T > {
	const scratch = mkdtempSync(
		join( tmpdir(), 'wp-package-compatibility-' )
	);
	try {
		return await run(
			createArtifactStore(
				cache ? resolve( cache ) : join( scratch, 'cache' ),
				scratch
			)
		);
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
