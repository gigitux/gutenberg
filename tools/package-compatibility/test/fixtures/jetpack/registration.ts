import type { RegressionFixture } from '../types.ts';

const loadDashboard = `
	for ( const handle of dependencies ) {
		if ( ! registeredHandles.includes( handle ) ) {
			throw Error( 'Dashboard was skipped because ' + handle + ' is unregistered' );
		}
	}
	await import( entry );
`;

// https://github.com/Automattic/jetpack/pull/47727
// https://github.com/Automattic/jetpack/pull/47728
// https://github.com/Automattic/jetpack/pull/49859
// https://github.com/Automattic/jetpack/pull/50291
// https://github.com/Automattic/jetpack/pull/50557
// https://github.com/Automattic/jetpack/pull/50587
export const scriptHandles: RegressionFixture = {
	name: 'WordPress skips dashboards with unregistered script handles',
	artifacts: {
		adminUi: {
			name: '@wordpress/admin-ui',
			version: '1.10.0',
			dependencies: { '@wordpress/ui': '*' },
			source: "import { Stack } from '@wordpress/ui'; export const header = Stack();",
		},
		dashboard: {
			name: '@jetpack/dashboard',
			version: '1.0.0',
			dependencies: { '@wordpress/ui': '*' },
			source: "import { ThemeProvider } from '@wordpress/ui'; export const ready = ThemeProvider();",
		},
		ui: {
			name: '@wordpress/ui',
			version: '0.17.0',
			dependencies: { '@wordpress/theme': '*' },
			source: `
				import { ThemeProvider } from '@wordpress/theme';
				export { ThemeProvider };
				export const Stack = () => 'ready';
			`,
		},
		theme: {
			name: '@wordpress/theme',
			version: '0.17.0',
			source: "export const ThemeProvider = () => 'ready';",
		},
	},
	scans: [
		{ bundle: 'adminUi', expected: [] },
		{ bundle: 'dashboard', expected: [] },
		{
			bundle: 'ui',
			expected: [
				{
					name: '@wordpress/theme',
					status: 'verified',
					releases: { '0.17.0': 'pass' },
				},
			],
		},
	],
	runs: [
		{
			name: 'Forms is skipped when its generated asset externalizes wp-ui',
			providers: [ 'ui', 'theme' ],
			source: `const entry = './adminUi/index.mjs'; const dependencies = [ 'wp-ui' ]; const registeredHandles = [ 'wp-theme' ]; ${ loadDashboard }`,
			error: 'wp-ui is unregistered',
		},
		{
			name: 'Forms starts once wp-ui is bundled and the asset no longer requests its handle',
			providers: [ 'ui', 'theme' ],
			source: `const entry = './adminUi/index.mjs'; const dependencies = [ 'wp-theme' ]; const registeredHandles = [ 'wp-theme' ]; ${ loadDashboard }`,
		},
		{
			name: 'the dashboard is skipped when the bundled UI pulls in an unregistered wp-theme',
			providers: [ 'ui', 'theme' ],
			source: `const entry = './dashboard/index.mjs'; const dependencies = [ 'wp-theme' ]; const registeredHandles = []; ${ loadDashboard }`,
			error: 'wp-theme is unregistered',
		},
		{
			name: 'the dashboard starts after the theme polyfill is registered',
			providers: [ 'ui', 'theme' ],
			source: `const entry = './dashboard/index.mjs'; const dependencies = [ 'wp-theme' ]; const registeredHandles = [ 'wp-theme' ]; ${ loadDashboard }`,
		},
	],
};
