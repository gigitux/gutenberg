import { error as writeError, log as writeLine } from 'node:console';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import semver from 'semver';
import { isWordPressPackageName } from './package-name.ts';
import { getDepsToBundle } from './dependency-extraction.ts';
import type { ArtifactStore } from './npm-artifacts.ts';
import { createArtifactStore } from './npm-artifacts.ts';
import type { PackageReport, PackageVersion } from './report.ts';

type CheckPeerRanges = (
	store: ArtifactStore,
	target: PackageVersion,
	options: { bundledRequests: ReadonlySet< string > }
) => Promise< PackageReport >;

const usage = `Usage: npm run package-compatibility -- --package <@wordpress/name@version> [--report <file>]
       npm run package-compatibility -- --all-bundled [--report-dir <directory>]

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
