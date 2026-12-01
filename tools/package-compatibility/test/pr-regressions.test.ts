import { spawnSync } from 'node:child_process';
import {
	mkdirSync,
	mkdtempSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { getDepsToBundle } from '../lib/dependency-extraction.ts';
import { checkPeerRanges } from '../lib/peer-ranges.ts';
import { themeProvider, widgetPrimitives } from './fixtures/jetpack/exports.ts';
import { peerRange } from './fixtures/jetpack/peer-range.ts';
import { allowlist, scriptHandles } from './fixtures/jetpack/registration.ts';
import {
	bootInit,
	charts,
	compose,
	coreDataPreload,
} from './fixtures/jetpack/runtime.ts';
import { consent } from './fixtures/woocommerce/consent.ts';
import { dataviewsRichText } from './fixtures/woocommerce/dataviews.ts';
import { duplicateUi } from './fixtures/woocommerce/duplicate-ui.ts';
import type { RegressionFixture } from './fixtures/types.ts';

const fixtures = [
	dataviewsRichText,
	themeProvider,
	widgetPrimitives,
	compose,
	scriptHandles,
	allowlist,
	consent,
	duplicateUi,
	charts,
	coreDataPreload,
	bootInit,
	peerRange,
];

const bundledRequests = getDepsToBundle();

async function withArtifacts< T >(
	artifacts: RegressionFixture[ 'artifacts' ],
	run: (
		packages: ReturnType< typeof writeArtifacts >,
		root: string
	) => T | Promise< T >
): Promise< T > {
	const root = mkdtempSync(
		join( tmpdir(), 'wp-package-compatibility-pr-' )
	);
	try {
		return await run( writeArtifacts( root, artifacts ), root );
	} finally {
		rmSync( root, { recursive: true, force: true } );
	}
}

function writeArtifacts(
	root: string,
	artifacts: RegressionFixture[ 'artifacts' ]
) {
	return Object.fromEntries(
		Object.entries( artifacts ).map(
			( [ id, { source, ...metadata } ] ) => {
				const directory = join( root, id );
				const manifest = {
					...metadata,
					exports: metadata.exports ?? './index.mjs',
				};
				mkdirSync( directory );
				writeFileSync( join( directory, 'index.mjs' ), source );
				writeFileSync(
					join( directory, 'package.json' ),
					JSON.stringify( manifest )
				);
				return [ id, { directory, manifest } ];
			}
		)
	);
}

describe.each( fixtures )( '$name', ( { artifacts, runs, scans } ) => {
	it.each( runs )( '$name', ( { providers, source, error } ) => {
		return withArtifacts( artifacts, ( packages, root ) => {
			for ( const id of providers ) {
				const { directory, manifest } = packages[ id ];
				const link = join( root, 'node_modules', manifest.name );
				mkdirSync( dirname( link ), { recursive: true } );
				symlinkSync( directory, link, 'junction' );
			}
			const result = spawnSync(
				process.execPath,
				[
					'--input-type=module',
					'--eval',
					`
					import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
					${ source }
					`,
				],
				{ cwd: root, encoding: 'utf8' }
			);
			expect( result.error ).toBeUndefined();
			expect( {
				status: result.status,
				stderr:
					error && result.stderr.includes( error )
						? error
						: result.stderr,
			} ).toEqual( { status: error ? 1 : 0, stderr: error ?? '' } );
		} );
	} );

	it.each( scans )(
		'reports the expected static compatibility for $bundle',
		async ( { bundle, expected } ) => {
			await withArtifacts( artifacts, async ( packages ) => {
				const releases = Object.values( packages );
				const report = await checkPeerRanges(
					{
						async registry( name ) {
							return {
								versions: Object.fromEntries(
									releases
										.filter(
											( { manifest } ) =>
												manifest.name === name
										)
										.map( ( { manifest } ) => [
											manifest.version,
											{},
										] )
								),
							};
						},
						async package( name, version ) {
							const artifact = releases.find(
								( { manifest } ) =>
									manifest.name === name &&
									manifest.version === version
							);
							if ( ! artifact ) {
								throw new Error(
									`Fixture missing for ${ name }@${ version }`
								);
							}
							return artifact;
						},
					},
					packages[ bundle ].manifest,
					{ bundledRequests }
				);
				expect(
					report.dependencies.map(
						( { name, status, checked, existingPeerRange } ) => ( {
							name,
							status,
							...( existingPeerRange && { existingPeerRange } ),
							releases: Object.fromEntries(
								checked.map( ( release ) => [
									release.version,
									release.status,
								] )
							),
						} )
					)
				).toEqual( expected );
			} );
		}
	);
} );
