import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { Manifest, PackageArtifact } from '../lib/npm-artifacts.ts';
import { checkWorkspacePeers } from '../lib/workspace-checks.ts';
import { privateApiOperations } from './fixtures/private-apis.ts';

const consumer = '@wordpress/dataviews';
const peer = '@wordpress/components';
const bundled = new Set( [ consumer ] );
let root: string;
const archives = new Map< string, PackageArtifact >();
const tags = new Map< string, Record< string, string > >();

beforeEach( () => {
	root = mkdtempSync( join( tmpdir(), 'wp-package-peer-ci-' ) );
} );

afterEach( () => {
	archives.clear();
	tags.clear();
	rmSync( root, { recursive: true, force: true } );
} );

function artifact( location: string, manifest: Manifest, source: string ) {
	const directory = join( root, location );
	mkdirSync( directory );
	writeFileSync( join( directory, 'index.mjs' ), source );
	return { directory, manifest };
}

function publish(
	name: string,
	version: string,
	source: string,
	exports: string | null = './index.mjs'
) {
	const release = artifact(
		`archive-${ name.split( '/' )[ 1 ] }-${ version }`,
		{ name, version, exports: exports ?? undefined },
		source
	);
	archives.set( `${ name }@${ version }`, release );
}

const store = {
	async registry( name: string ) {
		const prefix = `${ name }@`;
		const versions = [ ...archives.keys() ].filter( ( key ) =>
			key.startsWith( prefix )
		);
		return {
			versions: Object.fromEntries(
				versions.map( ( key ) => [ key.slice( prefix.length ), {} ] )
			),
			'dist-tags': tags.get( name ),
		};
	},
	async package( name: string, version: string ) {
		const release = archives.get( `${ name }@${ version }` );
		if ( ! release ) {
			throw new Error( `Missing fixture ${ name }@${ version }.` );
		}
		return release;
	},
};

it( 'checks the oldest published release in each declared range segment when CI limits the scan', async () => {
	const workspace = artifact(
		'dataviews',
		{
			name: consumer,
			version: '22.2.0',
			exports: './index.mjs',
			peerDependencies: {
				[ peer ]: '>=30.6.5 <=31.0.0 || >=45.0.0 <=45.2.0',
			},
		},
		`export { Button } from '${ peer }';`
	);
	publish( peer, '30.6.5', 'export const Other = null;' );
	publish( peer, '31.0.0', 'export const Button = null;' );
	publish( peer, '45.0.0', 'export const Button = null;', null );
	publish( peer, '45.2.0', 'export const Button = null;' );
	publish( peer, '45.3.0', 'export const Other = null;' );

	const checks = await checkWorkspacePeers(
		store,
		[ workspace ],
		new Set( [ workspace.directory ] ),
		bundled,
		{ maxReleases: 3 }
	);
	expect( checks ).toMatchObject( [
		{
			status: 'fail',
			peer,
			reason: expect.stringContaining( '30.6.5' ),
			releases: [
				{ version: '30.6.5', status: 'fail' },
				{ version: '45.0.0', status: 'unverified' },
				{ version: '45.2.0', status: 'pass' },
			],
		},
		{
			status: 'unverified',
			peer,
			skippedReleases: 1,
			reason: expect.stringContaining( '45.0.0' ),
		},
	] );
} );

it( 'flags a removed private member that the WordPress baseline release still unlocks', async () => {
	const workspace = artifact(
		'dataviews',
		{
			name: consumer,
			version: '22.2.0',
			exports: './index.mjs',
			peerDependencies: { [ peer ]: '>=30.6.5 <=45.2.0' },
		},
		`export { Button } from '${ peer }';`
	);
	const providerSource = ( member: string ) => `
		${ privateApiOperations( peer ) }
		export const privateApis = {};
		export const Button = null;
		lock( privateApis, { ${ member }: null } );
	`;
	const provider = artifact(
		'components',
		{
			name: peer,
			version: '45.2.0',
			exports: './index.mjs',
		},
		providerSource( 'Replacement' )
	);
	publish( peer, '45.2.0', providerSource( 'Menu' ) );
	publish( consumer, '22.1.0', `export { Button } from '${ peer }';` );
	publish(
		consumer,
		'20.0.0',
		`
		${ privateApiOperations( consumer ) }
		import { privateApis } from '${ peer }';
			const { Menu, AlreadyMissing } = unlock( privateApis );
			export { Menu, AlreadyMissing };
	`
	);
	tags.set( consumer, { 'wp-6.9': '20.0.0' } );

	const checks = await checkWorkspacePeers(
		store,
		[ workspace, provider ],
		new Set( [ provider.directory ] ),
		bundled
	);
	expect( checks ).toMatchObject( [
		{
			check: 'workspace-provider',
			version: '22.2.0',
			status: 'pass',
			peer,
		},
		{ check: 'released-consumer', version: '22.1.0', status: 'pass', peer },
		{
			check: 'released-consumer',
			version: '20.0.0',
			status: 'fail',
			peer,
			reason: expect.stringContaining( 'does not register Menu' ),
		},
	] );
} );

it( 'reports an undeclared extracted peer without inferring a supported range', async () => {
	const workspace = artifact(
		'dataviews',
		{
			name: consumer,
			version: '22.2.0',
			exports: './index.mjs',
			dependencies: { [ peer ]: 'file:../components' },
		},
		`export * from '${ peer }';`
	);
	const checks = await checkWorkspacePeers(
		store,
		[ workspace ],
		new Set( [ workspace.directory ] ),
		bundled
	);
	expect( checks ).toMatchObject( [
		{
			status: 'unverified',
			peer,
			reason: expect.stringContaining(
				'no declared WordPress peer range'
			),
		},
	] );
	expect(
		await checkWorkspacePeers( store, [ workspace ], new Set(), bundled )
	).toEqual( [] );
} );
