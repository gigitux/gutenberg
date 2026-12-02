import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { expect, it } from 'vitest';
import type { releaseRules } from '../lib/rules/index.ts';
import { publicExportFixture } from './fixtures/rules/public-export.ts';
import { privateMemberFixture } from './fixtures/rules/private-member.ts';
import type { RuleFixture } from './fixtures/rules/types.ts';
import { checkPeerRanges } from '../lib/peer-ranges.ts';

it.each( [
	{
		scenario: 'flags a source that is no longer reachable',
		relativePath: 'src/unused.ts',
		status: 'unmatched',
	},
	{
		scenario: 'flags a source whose imports are now checkable',
		relativePath: 'src/fallback.ts',
		status: 'unnecessary',
	},
	{
		scenario: 'flags a source that imports a missing export',
		relativePath: 'src/fallback.ts',
		providerSource: 'export const OtherProvider = true;',
		status: 'unnecessary',
	},
	{
		scenario: 'keeps the skip when the imports remain unverified',
		relativePath: 'src/fallback.ts',
		bundleSource: 'export * from "@wordpress/theme";',
	},
	{
		scenario: 'keeps the skip when the newest provider cannot be checked',
		relativePath: 'src/fallback.ts',
		providerExports: false,
	},
] )(
	'$scenario',
	async ( {
		relativePath,
		status,
		bundleSource,
		providerSource,
		providerExports = true,
	} ) => {
		const root = mkdtempSync( join( tmpdir(), 'package-compatibility-' ) );
		const bundle = { name: '@wordpress/example', version: '2.0.0' };
		const allowlist = new Map( [
			[
				bundle.name,
				new Map( [ [ relativePath, 'Known analyzer limitation.' ] ] ),
			],
		] );
		try {
			const consumer = join( root, 'consumer' );
			const provider = join( root, 'provider' );
			mkdirSync( consumer );
			mkdirSync( provider );
			writeFileSync(
				join( consumer, 'index.mjs' ),
				"export * from './fallback.mjs';"
			);
			writeFileSync(
				join( consumer, 'fallback.mjs' ),
				bundleSource ??
					'export { ThemeProvider } from "@wordpress/theme";'
			);
			writeFileSync(
				join( consumer, 'fallback.mjs.map' ),
				JSON.stringify( { version: 3, sources: [ 'src/fallback.ts' ] } )
			);
			writeFileSync(
				join( provider, 'index.mjs' ),
				providerSource ?? 'export const ThemeProvider = true;'
			);
			const report = await checkPeerRanges(
				{
					async registry() {
						return { versions: { '1.0.0': {} } };
					},
					async package( name, version ) {
						return {
							directory:
								name === bundle.name ? consumer : provider,
							manifest: {
								name,
								version,
								...( ( name === bundle.name ||
									providerExports ) && {
									exports: './index.mjs',
								} ),
								...( name === bundle.name && {
									dependencies: {
										'@wordpress/theme': '^1.0.0',
									},
								} ),
							},
						};
					},
				},
				bundle,
				{ bundledRequests: new Set(), allowlist }
			);
			expect( report.staleAllowlist ).toEqual(
				status
					? [
							{
								package: bundle.name,
								relativePath,
								reason: 'Known analyzer limitation.',
								status,
							},
						]
					: undefined
			);
		} finally {
			rmSync( root, { recursive: true, force: true } );
		}
	}
);

const fixtures = {
	'public-export': publicExportFixture,
	'private-member': privateMemberFixture,
} satisfies Record< keyof typeof releaseRules, RuleFixture >;

it.each( Object.values( fixtures ) )( '$description', async ( fixture ) => {
	const { consumer, provider, releases } = fixture;
	const root = mkdtempSync( join( tmpdir(), 'package-compatibility-' ) );
	try {
		const results = await checkPeerRanges(
			{
				async registry() {
					const versions = Object.keys( releases ).reverse();
					return {
						versions: Object.fromEntries(
							versions.map( ( version ) => [ version, {} ] )
						),
					};
				},
				async package( name, version ) {
					const directory = join( root, name, version );
					const isConsumer = name === consumer.manifest.name;
					const files = isConsumer
						? consumer.files
						: { ...provider.files, ...releases[ version ].files };
					for ( const [ path, contents ] of Object.entries(
						files
					) ) {
						const file = join( directory, path );
						mkdirSync( dirname( file ), { recursive: true } );
						writeFileSync( file, contents );
					}
					const manifest = isConsumer
						? consumer.manifest
						: { name, version, exports: provider.exports };
					return { directory, manifest };
				},
			},
			consumer.manifest,
			{ bundledRequests: new Set( fixture.bundledRequests ) }
		);
		const checked = Object.entries( releases ).flatMap(
			( [ version, { expected } ] ) =>
				expected === 'prerelease' ? [] : [ { version, ...expected } ]
		);
		expect( results.dependencies ).toEqual( [
			{
				name: provider.name,
				declaredRange:
					consumer.manifest.dependencies?.[ provider.name ],
				existingPeerRange: undefined,
				requires: fixture.requires,
				minimumVerified: fixture.minimumVerified,
				suggestedPeerRange: fixture.suggestedPeerRange,
				status: 'verified',
				checked,
			},
		] );
	} finally {
		rmSync( root, { recursive: true, force: true } );
	}
} );
