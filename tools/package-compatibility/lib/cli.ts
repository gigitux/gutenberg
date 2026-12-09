import { error as writeError, log as writeLine } from 'node:console';
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import semver from 'semver';
import { isWordPressPackageName } from './package-name.ts';
import { getDepsToBundle } from './dependency-extraction.ts';
import type { ArtifactStore } from './npm-artifacts.ts';
import { createArtifactStore } from './npm-artifacts.ts';
import type { PackageReport, PackageVersion } from './report.ts';
import { checkWorkspacePeers, readWorkspaces } from './workspace-checks.ts';

type CheckPeerRanges = (
	store: ArtifactStore,
	target: PackageVersion,
	options: { bundledRequests: ReadonlySet< string > }
) => Promise< PackageReport >;

const usage = `Usage: npm run package-compatibility -- --package <@wordpress/name@version> [--report <file>]
       npm run package-compatibility -- --all-bundled [--report-dir <directory>]
       npm run package-compatibility -- --check-peers <changed-package-directory> [...] [--max-releases <count>] [--report <file>]

Optional: --cache <directory>`;

function parsePackage( input: string ) {
	const separator = input.lastIndexOf( '@' );
	const name = input.slice( 0, separator );
	const version = semver.valid( input.slice( separator + 1 ) );
	if ( separator < 1 || ! isWordPressPackageName( name ) || ! version ) {
		throw new Error(
			'Pass an @wordpress/ package name and an exact version with --package, such as @wordpress/dataviews@22.1.0.'
		);
	}
	return { name, version };
}

export async function runCli(
	args: string[],
	checkPeerRanges: CheckPeerRanges
) {
	const { values } = parseArgs( {
		args,
		options: {
			package: { type: 'string' },
			'all-bundled': { type: 'boolean', default: false },
			'check-peers': { type: 'string', multiple: true, default: [] },
			'max-releases': { type: 'string' },
			cache: { type: 'string' },
			report: { type: 'string' },
			'report-dir': { type: 'string' },
			help: { type: 'boolean', short: 'h' },
		},
	} );
	if ( values.help ) {
		writeLine( usage );
		return 0;
	}
	if ( values[ 'check-peers' ].length ) {
		if (
			values.package !== undefined ||
			values[ 'all-bundled' ] ||
			values[ 'report-dir' ] !== undefined
		) {
			throw new Error( usage );
		}
		const limit = values[ 'max-releases' ];
		const maxReleases = limit === undefined ? undefined : Number( limit );
		if (
			limit !== undefined &&
			( ! /^\d+$/.test( limit ) ||
				! Number.isSafeInteger( maxReleases ) ||
				Number( maxReleases ) < 1 )
		) {
			throw new Error(
				'Pass a positive whole number with --max-releases.'
			);
		}
		return runWorkspaceCheck(
			values[ 'check-peers' ],
			values.cache,
			values.report,
			maxReleases
		);
	}
	if ( values[ 'max-releases' ] !== undefined ) {
		throw new Error( usage );
	}
	if ( values[ 'all-bundled' ] ) {
		if ( values.package !== undefined || values.report !== undefined ) {
			throw new Error( usage );
		}
		const { runBundledChecks } = await import( './bundled-packages.ts' );
		return runBundledChecks( {
			cache: values.cache,
			reportDirectory: values[ 'report-dir' ],
		} );
	}
	if (
		values.package === undefined ||
		values[ 'report-dir' ] !== undefined
	) {
		throw new Error( usage );
	}
	return runPeerCheck(
		{
			target: parsePackage( values.package ),
			cache: values.cache,
			reportPath: values.report,
		},
		checkPeerRanges
	);
}

async function runWorkspaceCheck(
	directories: string[],
	cache?: string,
	reportPath?: string,
	maxReleases?: number
) {
	const cwd = process.env.INIT_CWD ?? process.cwd();
	const root = new URL( '../../../packages/', import.meta.url );
	const scratch = mkdtempSync(
		join( tmpdir(), 'wp-package-compatibility-' )
	);
	try {
		const store = createArtifactStore(
			cache ? resolve( cwd, cache ) : join( scratch, 'cache' ),
			scratch
		);
		const workspaces = readWorkspaces( fileURLToPath( root ) );
		const checks = (
			await checkWorkspacePeers(
				store,
				workspaces,
				new Set(
					directories.map( ( directory ) =>
						resolve( cwd, directory )
					)
				),
				getDepsToBundle(),
				{ maxReleases }
			)
		).map( ( check ) => ( {
			...check,
			manifestPath: relative( cwd, check.manifestPath ),
		} ) );
		if ( reportPath ) {
			writeFileSync(
				resolve( cwd, reportPath ),
				JSON.stringify( { maxReleases, checks }, null, '\t' ) + '\n'
			);
		}
		const findings = checks.filter( ( check ) => check.status !== 'pass' );
		const summary = [];
		for ( const finding of findings ) {
			const label = `${ finding.consumer }@${ finding.version }${ finding.peer ? ` → ${ finding.peer }${ finding.range ? ` (${ finding.range })` : '' }` : '' }`;
			const severity = finding.status === 'fail' ? 'error' : 'warning';
			const message = `${ label }. ${ finding.reason }`;
			if ( process.env.GITHUB_ACTIONS === 'true' ) {
				const path = escapeAnnotation( finding.manifestPath )
					.replaceAll( ',', '%2C' )
					.replaceAll( ':', '%3A' );
				writeLine(
					`::${ severity } file=${ path }::${ escapeAnnotation( message ) }`
				);
			} else {
				writeLine( `${ severity.toUpperCase() } ${ message }` );
			}
			summary.push(
				`- **${ severity === 'error' ? 'Failed' : 'Unverified' }** ${ message
					.replace( /[\r\n]+/g, ' ' )
					.replaceAll( '&', '&amp;' )
					.replaceAll( '<', '&lt;' )
					.replaceAll( '>', '&gt;' ) }`
			);
		}
		const count = checks.filter(
			( check ) => check.status === 'pass'
		).length;
		const result = `${ count } verified, ${ findings.length } flagged.`;
		writeLine( result );
		if ( process.env.GITHUB_STEP_SUMMARY ) {
			appendFileSync(
				process.env.GITHUB_STEP_SUMMARY,
				`## Package peer compatibility\n\n${ result }\n\n${ summary.join( '\n' ) }\n`
			);
		}
		return findings.some( ( check ) => check.status === 'fail' ) ? 1 : 0;
	} finally {
		rmSync( scratch, { recursive: true, force: true } );
	}
}

function escapeAnnotation( value: string ) {
	return value
		.replaceAll( '%', '%25' )
		.replaceAll( '\r', '%0D' )
		.replaceAll( '\n', '%0A' );
}

async function runPeerCheck(
	{
		target,
		cache,
		reportPath,
	}: {
		target: PackageVersion;
		cache?: string;
		reportPath?: string;
	},
	checkPeerRanges: CheckPeerRanges
): Promise< 0 | 1 | 2 > {
	// npm runs the workspace script from its own directory.
	const workingDirectory = process.env.INIT_CWD ?? process.cwd();
	const scratch = mkdtempSync(
		join( tmpdir(), 'wp-package-compatibility-' )
	);
	try {
		const store = createArtifactStore(
			cache
				? resolve( workingDirectory, cache )
				: join( scratch, 'cache' ),
			scratch
		);
		const bundledRequests = getDepsToBundle();
		const report = await checkPeerRanges( store, target, {
			bundledRequests,
		} );
		printPeerReport( report );
		if ( reportPath ) {
			writeFileSync(
				resolve( workingDirectory, reportPath ),
				JSON.stringify( report, null, '\t' ) + '\n'
			);
		}
		return getExitCode( report );
	} catch ( error ) {
		writeError(
			`Could not complete the compatibility scan for ${ target.name }@${ target.version }.`
		);
		writeError( error );
		return 2;
	} finally {
		rmSync( scratch, { recursive: true, force: true } );
	}
}

function printPeerReport( report: PackageReport ) {
	writeLine(
		report.version ? `${ report.name }@${ report.version }` : report.name
	);
	for ( const skipped of report.skippedPaths ?? [] ) {
		writeLine(
			`Skipped ${ skipped.package }/${ skipped.relativePath } in ${ skipped.file }. ${ skipped.reason }`
		);
	}
	for ( const entry of report.staleAllowlist ?? [] ) {
		const path = `${ entry.package }/${ entry.relativePath }`;
		const explanation =
			entry.status === 'unmatched'
				? 'No scanned file maps to this source.'
				: 'The scanner can check this source.';
		writeError(
			`Stale allowlist entry ${ path }. ${ explanation } Review allowlist.json.`
		);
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

function getExitCode( report: PackageReport ): 0 | 1 | 2 {
	if (
		report.staleAllowlist?.length ||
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
