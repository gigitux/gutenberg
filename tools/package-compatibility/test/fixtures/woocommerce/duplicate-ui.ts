import type { RegressionFixture } from '../types.ts';

const ui = `
	export const context = Symbol();
	export const render = ( provider ) => {
		if ( provider !== context ) throw Error( 'Settings UI context crosses package copies' );
	};
`;

// https://github.com/woocommerce/woocommerce/pull/69932
export const duplicateUi: RegressionFixture = {
	name: 'WooCommerce settings must share the same bundled UI context',
	artifacts: {
		bundle: {
			name: '@woocommerce/admin-screens',
			version: '1.0.0',
			dependencies: {
				'@wordpress/ui': '0.17.0',
				'@wordpress/admin-ui': '*',
			},
			source: `
				import { context } from '@wordpress/admin-ui';
				import { render } from '@wordpress/ui';
				render( context );
			`,
		},
		adminUi: {
			name: '@wordpress/admin-ui',
			version: '2.4.1',
			dependencies: { '@wordpress/ui': '0.16.1' },
			source: "export { context } from './bundled-ui.mjs';",
		},
		fixedAdminUi: {
			name: '@wordpress/admin-ui',
			version: '2.5.0',
			dependencies: { '@wordpress/ui': '0.17.0' },
			source: "export { context } from '@wordpress/ui';",
		},
		oldUi: { name: '@wordpress/ui', version: '0.16.1', source: ui },
		currentUi: { name: '@wordpress/ui', version: '0.17.0', source: ui },
	},
	scans: [ { bundle: 'bundle', expected: [] } ],
	runs: [
		{
			name: 'the settings read a different UI context than admin-ui supplied',
			providers: [ 'adminUi', 'currentUi' ],
			source: "copyFileSync( './oldUi/index.mjs', './adminUi/bundled-ui.mjs' ); await import( './bundle/index.mjs' );",
			error: 'Settings UI context crosses package copies',
		},
		{
			name: 'the settings and admin-ui use the same context after deduplication',
			providers: [ 'fixedAdminUi', 'currentUi' ],
			source: "await import( './bundle/index.mjs' );",
		},
	],
};
