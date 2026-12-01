#!/usr/bin/env node

import { error as writeError, log as writeLine } from 'node:console';
import { parseArgs } from 'node:util';
import semver from 'semver';
import { isWordPressPackageName } from './lib/analysis/module-resolution.ts';

const usage = `Usage: wp-package-compatibility --package <name@version>

Optional: --dependency <@wordpress/name>, --report <report.json>, --cache <directory>`;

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
			dependency: { type: 'string', multiple: true, default: [] },
			cache: { type: 'string' },
			report: { type: 'string' },
			help: { type: 'boolean', short: 'h' },
		},
	} );
	if ( values.help ) {
		writeLine( usage );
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
	} );
}

try {
	await main();
} catch ( error ) {
	writeError( error instanceof Error ? error.message : String( error ) );
	process.exitCode = 2;
}
