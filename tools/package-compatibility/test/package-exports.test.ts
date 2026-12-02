import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { readBindings } from '../lib/analysis/import-visitor.ts';
import { readAllowlist } from '../lib/allowlist.ts';
import { analyzeProvider } from '../lib/analysis/provider.ts';
import { createConsumerRequirementsScanner } from '../lib/analysis/consumer-requirements.ts';

it( 'records static namespace reads and skips guarded reads', () => {
	const directory = mkdtempSync( join( tmpdir(), 'package-compatibility-' ) );
	try {
		const manifest = {
			name: 'bundle',
			version: '1.0.0',
			exports: './index.mjs',
		};
		writeFileSync(
			join( directory, 'index.mjs' ),
			`import * as controls from '@wordpress/components';
			const alias = controls;
			if ( controls.Optional ) { alias.Optional(); }
			export const App = () => [alias.Button(), alias['TextControl']()];`
		);
		const { requirements: imports } = createConsumerRequirementsScanner(
			directory,
			manifest,
			new Set( [ '@wordpress/components' ] ),
			new Set(),
			readBindings
		).scan();
		expect( imports.get( '@wordpress/components' ) ).toEqual( {
			members: new Map( [
				[ 'public-export', new Set( [ 'Button', 'TextControl' ] ) ],
			] ),
		} );
	} finally {
		rmSync( directory, { recursive: true, force: true } );
	}
} );

it( 'leaves namespace imports with unresolved uses unverified', () => {
	const directory = mkdtempSync( join( tmpdir(), 'package-compatibility-' ) );
	try {
		writeFileSync(
			join( directory, 'index.mjs' ),
			`import * as controls from '@wordpress/components';
			import * as icons from '@wordpress/icons';
			import * as theme from '@wordpress/theme';
			import { __dangerousOptInToUnstableAPIsOnlyForCoreModules as optIn } from '@wordpress/private-apis';
			const { unlock } = optIn( 'consent', 'package' );
			require('@wordpress/hooks');
			function localLoader(require) { require('./vendored-module'); }
			function shadow(icons) { return icons.Shadowed; }
			const alias = controls;
			export const ThemeProvider = theme.ThemeProvider ?? unlock( theme.privateApis ).ThemeProvider;
			export const App = (name, render) => render(alias, alias.Button, icons[name]);`
		);
		const { requirements: imports } = createConsumerRequirementsScanner(
			directory,
			{ name: 'bundle', version: '1.0.0', exports: './index.mjs' },
			new Set( [
				'@wordpress/components',
				'@wordpress/icons',
				'@wordpress/theme',
				'@wordpress/hooks',
			] ),
			new Set(),
			readBindings
		).scan();
		expect( imports.get( '@wordpress/components' ) ).toEqual( {
			members: new Map( [
				[ 'public-export', new Set( [ 'Button' ] ) ],
			] ),
			unknownReason:
				'index.mjs: A namespace escapes or is accessed with a computed key.',
		} );
		expect( imports.get( '@wordpress/hooks' )?.unknownReason ).toBe(
			'index.mjs: The exports used by a dynamic module request could not be determined.'
		);
		expect( imports.get( '@wordpress/icons' ) ).toEqual( {
			members: new Map(),
			unknownReason:
				'index.mjs: A namespace escapes or is accessed with a computed key.',
		} );
		expect( imports.get( '@wordpress/theme' ) ).toEqual( {
			members: new Map( [
				[ 'public-export', new Set( [ 'ThemeProvider' ] ) ],
			] ),
			unknownReason:
				'index.mjs: The members read from privateApis could not be determined.',
		} );
	} finally {
		rmSync( directory, { recursive: true, force: true } );
	}
} );

it( 'skips emitted files mapped only to an allowlisted source', () => {
	const directory = mkdtempSync( join( tmpdir(), 'package-compatibility-' ) );
	try {
		mkdirSync( join( directory, 'nested' ) );
		writeFileSync(
			join( directory, 'index.mjs' ),
			"export * from './fallback.mjs'; export * from './nested/fallback.mjs';"
		);
		writeFileSync(
			join( directory, 'index.mjs.map' ),
			JSON.stringify( { version: 3, sources: [ 'src/index.ts' ] } )
		);
		writeFileSync(
			join( directory, 'fallback.mjs' ),
			"export * from './missing.mjs';"
		);
		writeFileSync(
			join( directory, 'nested', 'fallback.mjs' ),
			"export { ThemeProvider } from '@wordpress/theme';"
		);
		writeFileSync(
			join( directory, 'fallback.mjs.map' ),
			JSON.stringify( {
				version: 3,
				sources: [ 'src/fallback.ts' ],
			} )
		);
		writeFileSync(
			join( directory, 'nested', 'fallback.mjs.map' ),
			JSON.stringify( {
				version: 3,
				sourceRoot: '../src',
				sources: [ 'fallback.ts', 'another-source.ts' ],
			} )
		);
		const entry = {
			package: '@wordpress/ui',
			relativePath: 'src/fallback.ts',
			reason: 'The compatibility fallback is reviewed separately.',
		};
		const allowlistPath = join( directory, 'allowlist.json' );
		writeFileSync(
			allowlistPath,
			JSON.stringify( [
				entry,
				{
					package: '@wordpress/fields',
					relativePath: 'src/index.ts',
					reason: 'This entry applies only to the fields package.',
				},
			] )
		);
		const { requirements, skippedPaths } =
			createConsumerRequirementsScanner(
				directory,
				{
					name: '@wordpress/ui',
					version: '1.0.0',
					exports: './index.mjs',
				},
				new Set( [ '@wordpress/theme' ] ),
				new Set(),
				readBindings
			).scan( readAllowlist( allowlistPath ).get( '@wordpress/ui' ) );
		expect( skippedPaths ).toEqual( [
			{ ...entry, file: 'fallback.mjs' },
		] );
		expect( requirements.get( '@wordpress/theme' ) ).toEqual( {
			members: new Map( [
				[ 'public-export', new Set( [ 'ThemeProvider' ] ) ],
			] ),
		} );
	} finally {
		rmSync( directory, { recursive: true, force: true } );
	}
} );

it( 'follows wildcard re-exports from a package subpath through ES modules', () => {
	const directory = mkdtempSync( join( tmpdir(), 'package-compatibility-' ) );
	try {
		const manifest = {
			name: '@wordpress/components',
			version: '1.0.0',
			exports: { './features/*': './*.mjs' },
		};
		for ( const [ name, source ] of Object.entries( {
			'widget.mjs':
				"export * from './leaf.mjs'; export * from './empty.mjs';",
			'leaf.mjs':
				"export * from './widget.mjs'; export const Widget = true; export default false;",
			'empty.mjs': '',
		} ) ) {
			writeFileSync( join( directory, name ), source );
		}
		expect(
			analyzeProvider(
				directory,
				manifest
			)( '@wordpress/components/features/widget' )?.getPublicExportNames()
		).toEqual( new Set( [ 'Widget' ] ) );
	} finally {
		rmSync( directory, { recursive: true, force: true } );
	}
} );
