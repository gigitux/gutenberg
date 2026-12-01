import { privateApiOperations, privateApiSource } from '../private-apis.ts';
import type { RegressionFixture } from '../types.ts';

// https://github.com/Automattic/jetpack/pull/50908
export const compose: RegressionFixture = {
	name: 'The rich-text polyfill needs the private delegated listener when compose is external',
	artifacts: {
		bundle: {
			name: '@wordpress/rich-text',
			version: '7.51.0',
			dependencies: { '@wordpress/compose': '*' },
			source: `
				import * as compose from '@wordpress/compose';
				${ privateApiOperations( '@wordpress/rich-text' ) }
				export const ready = unlock( compose.privateApis ).subscribeDelegatedListener();
			`,
		},
		core: {
			name: '@wordpress/compose',
			version: '7.33.0',
			source: 'export const compose = () => {};',
		},
		bundled: {
			name: '@wordpress/compose',
			version: '7.51.0',
			source: `
				${ privateApiOperations( '@wordpress/compose' ) }
				export const privateApis = {};
				lock( privateApis, { subscribeDelegatedListener: () => 'ready' } );
			`,
		},
		registry: {
			name: '@wordpress/private-apis',
			version: '1.0.0',
			source: `const allowed = new Set( [ '@wordpress/rich-text', '@wordpress/compose' ] ); ${ privateApiSource }`,
		},
	},
	scans: [
		{
			bundle: 'bundle',
			expected: [
				{
					name: '@wordpress/compose',
					status: 'unverified',
					releases: { '7.33.0': 'unverified', '7.51.0': 'pass' },
				},
			],
		},
	],
	runs: [
		{
			name: 'rich-text crashes with Core compose',
			providers: [ 'registry', 'core' ],
			source: "await import( './bundle/index.mjs' );",
			error: 'Cannot unlock an undefined object',
		},
		{
			name: 'rich-text starts with the matching bundled compose',
			providers: [ 'registry', 'bundled' ],
			source: "await import( './bundle/index.mjs' );",
		},
	],
};

// https://github.com/Automattic/jetpack/pull/50721
// https://github.com/Automattic/jetpack/pull/50796
// https://github.com/Automattic/jetpack/pull/51016
export const charts: RegressionFixture = {
	name: 'An opaque CommonJS React shim crashes a script module at evaluation time',
	artifacts: {
		bundle: {
			name: '@jetpack/charts',
			version: '1.0.0',
			dependencies: { '@wordpress/ui': '*', react: '*' },
			source: `
				const require = ( name ) => {
					throw Error( 'Dynamic require of "' + name + '" is not supported' );
				};
				export const icon = require( 'react' ).createElement( 'button' );
			`,
		},
		fixed: {
			name: '@jetpack/charts',
			version: '1.0.1',
			dependencies: { '@wordpress/ui': '*' },
			source: `import { IconButton } from '@wordpress/ui'; export const icon = IconButton();`,
		},
		ui: {
			name: '@wordpress/ui',
			version: '1.0.0',
			dependencies: { react: '*' },
			source: `import { createElement } from 'react'; export const IconButton = () => createElement( 'button' );`,
		},
		react: {
			name: 'react',
			version: '1.0.0',
			source: 'export const createElement = ( type ) => ( { type } );',
		},
	},
	scans: [
		{ bundle: 'bundle', expected: [] },
		{ bundle: 'fixed', expected: [] },
	],
	runs: [
		{
			name: 'React is available but the pre-bundled require shim still throws',
			providers: [ 'react' ],
			source: "await import( './bundle/index.mjs' );",
			error: 'Dynamic require of "react" is not supported',
		},
		{
			name: 'the script module starts when UI reaches React through a static import',
			providers: [ 'react', 'ui' ],
			source: "await import( './fixed/index.mjs' );",
		},
	],
};

const preload = `
	import { getSite } from '@wordpress/core-data';
	export const ready = getSite( new Map( preloadEntries ) );
`;

// https://github.com/Automattic/jetpack/pull/54396
export const coreDataPreload: RegressionFixture = {
	name: 'WordPress 7.1 falls back to a REST request when the preloaded field list differs',
	artifacts: {
		bundle: {
			name: '@wordpress/build',
			version: '0.26.0',
			dependencies: { '@wordpress/core-data': '*' },
			source: `const preloadEntries = [ [ 'build field list', {} ] ]; ${ preload }`,
		},
		fixed: {
			name: '@wordpress/build',
			version: '0.26.1',
			dependencies: { '@wordpress/core-data': '*' },
			source: `const preloadEntries = [ [ 'build field list', {} ], [ '7.1 field list', {} ] ]; ${ preload }`,
		},
		core: {
			name: '@wordpress/core-data',
			version: '1.0.0',
			source: `
				export function getSite( preloaded ) {
					if ( ! preloaded.has( '7.1 field list' ) ) {
						throw Error( 'Fallback REST request returned HTTP 429' );
					}
					return preloaded.get( '7.1 field list' );
				}
			`,
		},
	},
	scans: [
		{
			bundle: 'bundle',
			expected: [
				{
					name: '@wordpress/core-data',
					status: 'verified',
					releases: { '1.0.0': 'pass' },
				},
			],
		},
		{
			bundle: 'fixed',
			expected: [
				{
					name: '@wordpress/core-data',
					status: 'verified',
					releases: { '1.0.0': 'pass' },
				},
			],
		},
	],
	runs: [
		{
			name: 'the mismatched preload triggers the blocked request',
			providers: [ 'core' ],
			source: "await import( './bundle/index.mjs' );",
			error: 'Fallback REST request returned HTTP 429',
		},
		{
			name: 'preloading both field lists avoids the request',
			providers: [ 'core' ],
			source: "await import( './fixed/index.mjs' );",
		},
	],
};

// https://github.com/Automattic/jetpack/pull/50309
export const bootInit: RegressionFixture = {
	name: 'The boot export exists but its older implementation ignores initModules',
	artifacts: {
		bundle: {
			name: '@jetpack/dashboard',
			version: '1.0.0',
			dependencies: { '@wordpress/boot': '*' },
			source: `
				import { initSinglePage } from '@wordpress/boot';
				let initialized = false;
				initSinglePage( { initModules: [ () => { initialized = true; } ] } );
				if ( ! initialized ) throw Error( 'Dashboard init hook never ran' );
			`,
		},
		old: {
			name: '@wordpress/boot',
			version: '0.16.0',
			source: 'export function initSinglePage() {}',
		},
		new: {
			name: '@wordpress/boot',
			version: '0.17.0',
			source: 'export function initSinglePage( { initModules } ) { initModules.forEach( ( run ) => run() ); }',
		},
	},
	scans: [
		{
			bundle: 'bundle',
			expected: [
				{
					name: '@wordpress/boot',
					status: 'verified',
					releases: { '0.16.0': 'pass', '0.17.0': 'pass' },
				},
			],
		},
	],
	runs: [
		{
			name: 'the older boot serves the export without running the hook',
			providers: [ 'old' ],
			source: "await import( './bundle/index.mjs' );",
			error: 'Dashboard init hook never ran',
		},
		{
			name: 'the replacement boot runs the hook',
			providers: [ 'new' ],
			source: "await import( './bundle/index.mjs' );",
		},
	],
};
