import { privateApiOperations, privateApiSource } from '../private-apis.ts';
import type { RegressionFixture } from '../types.ts';

// https://github.com/woocommerce/woocommerce/pull/69261
export const consent: RegressionFixture = {
	name: 'The WooCommerce resolver can select an older core-data with a different opt-in agreement',
	artifacts: {
		old: {
			name: '@wordpress/core-data',
			version: '6.35.0',
			dependencies: { '@wordpress/private-apis': '*' },
			source: `${ privateApiOperations( '@wordpress/core-data', 'old consent' ) } export const ready = Boolean( lock );`,
		},
		current: {
			name: '@wordpress/core-data',
			version: '7.0.0',
			dependencies: { '@wordpress/private-apis': '*' },
			source: `${ privateApiOperations( '@wordpress/core-data' ) } export const ready = Boolean( lock );`,
		},
		registry: {
			name: '@wordpress/private-apis',
			version: '1.0.0',
			source: `const allowed = new Set( [ '@wordpress/core-data' ] ); ${ privateApiSource }`,
		},
		preset: {
			name: '@woocommerce/jest-preset-fixture',
			version: '1.0.0',
			dependencies: { '@wordpress/core-data': '*' },
			source: "import { ready } from '@wordpress/core-data'; export { ready };",
		},
	},
	scans: [
		{
			bundle: 'preset',
			expected: [
				{
					name: '@wordpress/core-data',
					status: 'verified',
					releases: { '6.35.0': 'pass', '7.0.0': 'pass' },
				},
			],
		},
		{
			bundle: 'old',
			expected: [
				{
					name: '@wordpress/private-apis',
					status: 'verified',
					releases: { '1.0.0': 'pass' },
				},
			],
		},
	],
	runs: [
		{
			name: 'the hoisted core-data fails during opt-in',
			providers: [ 'old', 'registry' ],
			source: "await import( './preset/index.mjs' );",
			error: 'Private API consent does not match',
		},
		{
			name: 'the selected compatible core-data starts',
			providers: [ 'current', 'registry' ],
			source: "await import( './preset/index.mjs' );",
		},
	],
};
