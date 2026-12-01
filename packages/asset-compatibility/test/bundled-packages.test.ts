import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { checkBundledPeerRanges } from '../lib/bundled-packages.ts';

it( 'checks the latest stable release of every bundled package and continues past unavailable packages', async () => {
	const root = mkdtempSync( join( tmpdir(), 'asset-compatibility-' ) );
	try {
		function write( path: string, contents: string ) {
			const file = join( root, path );
			mkdirSync( dirname( file ), { recursive: true } );
			writeFileSync( file, contents );
		}
		const extractor = '@wordpress/dependency-extraction-webpack-plugin';
		write(
			`${ extractor }/lib/util.js`,
			`
			const BUNDLED_PACKAGES = [ '@wordpress/last', '@wordpress/first/wp', '@wordpress/first', '@wordpress/gap' ];
			throw new Error( 'The extractor must not be executed.' );
		`
		);
		for ( const name of [ '@wordpress/first', '@wordpress/last' ] ) {
			write(
				`${ name }/index.mjs`,
				`
					import { Button } from '@wordpress/components';
					import { bundled } from '@wordpress/first';
					export { Button, bundled };
					export function vendorModule( require ) {
						return require( './streams' );
					}
				`
			);
		}
		write(
			'@wordpress/components/index.mjs',
			'export const Button = () => null;'
		);

		const store = {
			registry: vi.fn( async ( name: string ) => {
				if ( name === '@wordpress/gap' ) {
					throw new Error( 'Package is unavailable.' );
				}
				return { versions: { '1.0.0': {}, '2.0.0-beta.1': {} } };
			} ),
			package: vi.fn( async ( name: string, version: string ) => ( {
				directory: join( root, name ),
				manifest: {
					name,
					version,
					module: 'index.mjs',
					dependencies: {
						'@wordpress/components': '^1.0.0',
						'@wordpress/first': '^1.0.0',
					},
				},
			} ) ),
		};
		const onReport = vi.fn();
		const report = await checkBundledPeerRanges(
			store,
			[
				'@wordpress/components',
				'@wordpress/absent',
				'@wordpress/first',
			],
			onReport
		);
		expect( report ).toMatchObject( {
			extractor: { name: extractor, version: '1.0.0' },
			packages: [
				{
					name: '@wordpress/first',
					version: '1.0.0',
					dependencies: [
						{
							name: '@wordpress/components',
							minimumVerified: '1.0.0',
						},
					],
				},
				{
					name: '@wordpress/gap',
					dependencies: [],
					error: 'Package is unavailable.',
				},
				{
					name: '@wordpress/last',
					version: '1.0.0',
					dependencies: [
						{
							name: '@wordpress/components',
							minimumVerified: '1.0.0',
						},
					],
				},
			],
			unmatchedDependencies: [ '@wordpress/absent', '@wordpress/first' ],
		} );
		expect( onReport.mock.calls ).toEqual(
			report.packages.map( ( entry ) => [ entry ] )
		);
		expect( store.package.mock.calls ).toEqual( [
			[ extractor, '1.0.0' ],
			[ '@wordpress/first', '1.0.0' ],
			[ '@wordpress/components', '1.0.0' ],
			[ '@wordpress/last', '1.0.0' ],
		] );
	} finally {
		rmSync( root, { recursive: true, force: true } );
	}
} );
