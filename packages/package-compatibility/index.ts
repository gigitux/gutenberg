#!/usr/bin/env node

import { error as writeError, log as writeLine } from 'node:console';
import { parseArgs } from 'node:util';
import semver from 'semver';
import { isWordPressPackageName } from './lib/analysis/module-resolution.ts';

const usage = `Usage: wp-package-compatibility --package <name@version>
       wp-package-compatibility --check-peers <built-package-directory> [...]

Use --check-peers once for each built package directory.
Optional: --cache <directory>, --max-releases <count>
Use --max-releases to check only the newest stable releases per dependency.
With --package: --dependency <@wordpress/name>, --report <report.json>`;

function parsePackage( input: string ) {
	const separator = input.lastIndexOf( '@' );
	const name = input.slice( 0, separator );
	const version = semver.valid( input.slice( separator + 1 ) );
	if (
		separator < 1 ||
		! /^(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+$/.test( name ) ||
		! version
	) {
		throw new Error(
			'Pass an exact npm package version such as @wordpress/dataviews@22.1.0.'
		);
	}
	return { name, version };
}

async function main() {
	const { values } = parseArgs( {
		options: {
			package: { type: 'string' },
			'check-peers': { type: 'string', multiple: true, default: [] },
			dependency: { type: 'string', multiple: true, default: [] },
			cache: { type: 'string' },
			'max-releases': { type: 'string' },
			report: { type: 'string' },
			help: { type: 'boolean', short: 'h' },
		},
	} );
	if ( values.help ) {
		writeLine( usage );
		return;
	}
	let maxReleases;
	const releaseLimit = values[ 'max-releases' ];
	if ( releaseLimit !== undefined ) {
		maxReleases = Number( releaseLimit );
		if (
			! /^\d+$/.test( releaseLimit ) ||
			! Number.isSafeInteger( maxReleases ) ||
			maxReleases < 1
		) {
			throw new Error(
				'Pass a positive whole number to --max-releases.'
			);
		}
	}
	if ( values[ 'check-peers' ].length ) {
		if (
			values.package !== undefined ||
			values.dependency.length ||
			values.report !== undefined
		) {
			throw new Error(
				'Use --check-peers with built package directories. --package, --dependency, and --report are for published package analysis.'
			);
		}
		const { runDeclaredPeerChecks } = await import( './lib/cli.ts' );
		process.exitCode = await runDeclaredPeerChecks(
			values[ 'check-peers' ],
			{ cache: values.cache, maxReleases }
		);
		return;
	}
	if ( values.package === undefined ) {
		throw new Error( usage );
	}
	const invalidDependency = values.dependency.find(
		( name ) => ! isWordPressPackageName( name )
	);
	if ( invalidDependency !== undefined ) {
		throw new Error(
			`Use an @wordpress/ package name with --dependency. Received ${ JSON.stringify(
				invalidDependency
			) }.`
		);
	}
	const { runPeerCheck } = await import( './lib/cli.ts' );
	process.exitCode = await runPeerCheck( {
		target: parsePackage( values.package ),
		dependencies: values.dependency,
		cache: values.cache,
		reportPath: values.report,
		maxReleases,
	} );
}

try {
	await main();
} catch ( error ) {
	writeError( error instanceof Error ? error.message : String( error ) );
	process.exitCode = 2;
}
