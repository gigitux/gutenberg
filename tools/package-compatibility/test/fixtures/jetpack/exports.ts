import type { RegressionFixture } from '../types.ts';

const dashboard =
	"if ( ( await import( './bundle/index.mjs' ) ).ready !== 'ready' ) throw Error( 'Dashboard failed to start' );";

// https://github.com/Automattic/jetpack/pull/50515
// https://github.com/Automattic/jetpack/pull/50676
// https://github.com/Automattic/jetpack/pull/51847
// https://github.com/Automattic/jetpack/pull/53880
// https://github.com/Automattic/jetpack/pull/50309
export const themeProvider: RegressionFixture = {
	name: 'Dashboard requires the public ThemeProvider unless it has a fallback',
	artifacts: {
		baseline: {
			name: '@wordpress/boot',
			version: '0.16.0',
			source: "export const ready = 'ready';",
		},
		bundle: {
			name: '@wordpress/boot',
			version: '0.17.0',
			dependencies: { '@wordpress/theme': '*' },
			source: `
				import * as theme from '@wordpress/theme';
				export const ready = theme.ThemeProvider();
			`,
		},
		guarded: {
			name: '@jetpack/videopress',
			version: '1.0.0',
			dependencies: { '@wordpress/theme': '*' },
			source: `
				import * as theme from '@wordpress/theme';
				export function render() {
					if ( theme.ThemeProvider ) {
						return theme.ThemeProvider();
					}
					return 'ready';
				}
				export const ready = render();
			`,
		},
		old: {
			name: '@wordpress/theme',
			version: '0.15.1',
			source: 'export const privateApis = {};',
		},
		current: {
			name: '@wordpress/theme',
			version: '0.17.0',
			source: "export const privateApis = {}; export const ThemeProvider = () => 'ready';",
		},
	},
	scans: [
		{
			bundle: 'bundle',
			expected: [
				{
					name: '@wordpress/theme',
					status: 'verified',
					releases: { '0.15.1': 'fail', '0.17.0': 'pass' },
				},
			],
		},
		{
			bundle: 'guarded',
			expected: [
				{
					name: '@wordpress/theme',
					status: 'unverified',
					releases: {},
				},
			],
		},
	],
	runs: [
		{
			name: 'the previous boot starts with the Core provider',
			providers: [ 'old' ],
			source: dashboard.replace( './bundle/', './baseline/' ),
		},
		{
			name: 'the previous boot starts with the new provider',
			providers: [ 'current' ],
			source: dashboard.replace( './bundle/', './baseline/' ),
		},
		{
			name: 'boot fails with the Core provider',
			providers: [ 'old' ],
			source: dashboard,
			error: 'ThemeProvider is not a function',
		},
		{
			name: 'boot starts when the provider exposes ThemeProvider',
			providers: [ 'current' ],
			source: dashboard,
		},
		{
			name: 'the VideoPress guard works with the Core provider',
			providers: [ 'old' ],
			source: dashboard.replace( './bundle/', './guarded/' ),
		},
	],
};

// https://github.com/Automattic/jetpack/pull/54834
export const widgetPrimitives: RegressionFixture = {
	name: 'The Stats dashboard needs the widget-primitives export from its selected provider',
	artifacts: {
		bundle: {
			name: '@jetpack/widgets-toolkit',
			version: '1.0.0',
			dependencies: { '@wordpress/widget-primitives': '^0.11.0' },
			source: `
				import { useWidgetIdentity } from '@wordpress/widget-primitives';
				export const ready = useWidgetIdentity();
			`,
		},
		core: {
			name: '@wordpress/widget-primitives',
			version: '0.10.0',
			source: 'export const useWidgetHost = () => ( {} );',
		},
		bundled: {
			name: '@wordpress/widget-primitives',
			version: '0.11.0',
			source: "export const useWidgetHost = () => ( {} ); export const useWidgetIdentity = () => 'ready';",
		},
	},
	scans: [
		{
			bundle: 'bundle',
			expected: [
				{
					name: '@wordpress/widget-primitives',
					status: 'verified',
					releases: { '0.10.0': 'fail', '0.11.0': 'pass' },
				},
			],
		},
	],
	runs: [
		{
			name: 'the runtime serves Core despite the newer declared range',
			providers: [ 'core' ],
			source: dashboard,
			error: "does not provide an export named 'useWidgetIdentity'",
		},
		{
			name: 'the runtime serves the bundled provider',
			providers: [ 'bundled' ],
			source: dashboard,
		},
	],
};
