import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { readPackageExports } from '../lib/analysis/package-exports.ts';
import { readPackageImports } from '../lib/analysis/package-imports.ts';

it( 'records required namespace reads and skips reads guarded by a fallback check', () => {
	const directory = mkdtempSync( join( tmpdir(), 'package-compatibility-' ) );
	try {
		const manifest = {
			name: 'bundle',
			version: '1.0.0',
			module: 'index.mjs',
		};
		writeFileSync(
			join( directory, 'index.mjs' ),
			`import * as controls from '@wordpress/components';
			const alias = controls;
			if ( alias.Optional ) { alias.Optional(); }
			export const App = () => alias.Button();`
		);
		const imports = readPackageImports(
			directory,
			manifest,
			new Set( [ '@wordpress/components' ] ),
			new Set()
		);
		expect( imports.get( '@wordpress/components' )?.names ).toEqual(
			new Set( [ 'Button' ] )
		);
	} finally {
		rmSync( directory, { recursive: true, force: true } );
	}
} );

it( 'resolves wildcard subpath exports and shared CommonJS re-exports', () => {
	const directory = mkdtempSync( join( tmpdir(), 'package-compatibility-' ) );
	try {
		const manifest = {
			name: '@wordpress/components',
			version: '1.0.0',
			exports: { '.': './index.cjs', './features/*': './*.mjs' },
		};
		for ( const [ name, source ] of Object.entries( {
			'widget.mjs': "export * from './leaf.mjs';",
			'leaf.mjs': 'export const Widget = true; export default false;',
			'index.cjs':
				"if (flag) module.exports = require('./one.cjs'); else module.exports = require('./two.cjs');",
			'one.cjs': 'exports.shared = 1; exports.oneBranch = 1;',
			'two.cjs': 'exports.shared = 2;',
		} ) ) {
			writeFileSync( join( directory, name ), source );
		}
		expect(
			readPackageExports( directory, manifest, './features/widget' )
		).toEqual( new Set( [ 'Widget' ] ) );
		expect( readPackageExports( directory, manifest, '.' ) ).toEqual(
			new Set( [ 'default', 'shared' ] )
		);
	} finally {
		rmSync( directory, { recursive: true, force: true } );
	}
} );
