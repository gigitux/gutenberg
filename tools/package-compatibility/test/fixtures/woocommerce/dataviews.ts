import { privateApiOperations, privateApiSource } from '../private-apis.ts';
import type { RegressionFixture } from '../types.ts';

const richTextSource = `
	${ privateApiOperations( '@wordpress/rich-text' ) }
	export const privateApis = {};
	const useRichText = () => 'ready';
`;
const render =
	"if ( ( await import( './bundle/index.mjs' ) ).ready !== 'ready' ) throw Error( 'DataForm failed to start' );";

// https://github.com/woocommerce/woocommerce/pull/67369
// https://github.com/woocommerce/woocommerce/pull/66758
// https://github.com/woocommerce/woocommerce/pull/66781
// https://github.com/Automattic/jetpack/pull/50908
// https://github.com/Automattic/jetpack/pull/49859
export const dataviewsRichText: RegressionFixture = {
	name: 'DataViews starts only when rich-text provides the private control APIs',
	artifacts: {
		baseline: {
			name: '@wordpress/dataviews',
			version: '17.1.0',
			source: "export const ready = 'ready';",
		},
		bundle: {
			name: '@wordpress/dataviews',
			version: '17.2.0',
			dependencies: {
				'@wordpress/private-apis': '*',
				'@wordpress/rich-text': '*',
			},
			source: `
				import * as richText from '@wordpress/rich-text';
				${ privateApiOperations( '@wordpress/dataviews' ) }
				const { useRichText, InputEventContext, KeyboardShortcutContext, inputEventsListener, shortcutsListener } = unlock( richText.privateApis );
				export const ready = [ InputEventContext, KeyboardShortcutContext, inputEventsListener, shortcutsListener ].every( Boolean ) && useRichText();
			`,
		},
		missingExport: {
			name: '@wordpress/rich-text',
			version: '7.33.2',
			source: 'export const create = () => ( {} );',
		},
		partial: {
			name: '@wordpress/rich-text',
			version: '7.50.0',
			source: `${ richTextSource } lock( privateApis, { useRichText } );`,
		},
		complete: {
			name: '@wordpress/rich-text',
			version: '7.51.0',
			source: `
				${ richTextSource }
				lock( privateApis, { useRichText, InputEventContext: {}, KeyboardShortcutContext: {}, inputEventsListener() {}, shortcutsListener() {} } );
			`,
		},
		registry: {
			name: '@wordpress/private-apis',
			version: '1.0.0',
			source: `
				const allowed = new Set( [ '@wordpress/dataviews', '@wordpress/rich-text' ] );
				${ privateApiSource }
			`,
		},
	},
	scans: [
		{ bundle: 'baseline', expected: [] },
		{
			bundle: 'bundle',
			expected: [
				{
					name: '@wordpress/private-apis',
					status: 'verified',
					releases: { '1.0.0': 'pass' },
				},
				{
					name: '@wordpress/rich-text',
					status: 'unverified',
					releases: {
						'7.33.2': 'unverified',
						'7.50.0': 'fail',
						'7.51.0': 'pass',
					},
				},
			],
		},
	],
	runs: [
		{
			name: '17.1 starts with Core rich-text',
			providers: [ 'missingExport' ],
			source: render.replace( './bundle/', './baseline/' ),
		},
		{
			name: '17.1 starts with polyfilled rich-text',
			providers: [ 'registry', 'complete' ],
			source: render.replace( './bundle/', './baseline/' ),
		},
		{
			name: '17.2 fails against Core without privateApis',
			providers: [ 'registry', 'missingExport' ],
			source: render,
			error: 'Cannot unlock an undefined object',
		},
		{
			name: '17.2 fails against an incomplete lock',
			providers: [ 'registry', 'partial' ],
			source: render,
			error: 'DataForm failed to start',
		},
		{
			name: '17.2 starts with the completed lock',
			providers: [ 'registry', 'complete' ],
			source: render,
		},
		{
			name: '17.2 fails when rich-text is locked by a second copy of the registry',
			providers: [ 'registry', 'complete' ],
			source: `
				let richTextSource = readFileSync( './complete/index.mjs', 'utf8' );
				copyFileSync( './registry/index.mjs', './complete/second-registry.mjs' );
				richTextSource = richTextSource.replace( '@wordpress/private-apis', './second-registry.mjs' );
				writeFileSync( './complete/index.mjs', richTextSource );
				${ render }
			`,
			error: 'Cannot unlock an object that was not locked before',
		},
	],
};
