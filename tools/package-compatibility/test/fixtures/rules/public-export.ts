import type { RuleFixture } from './types.ts';

const icons = { 'icons.mjs': 'export const createIcon = () => null;' };

export const publicExportFixture: RuleFixture = {
	description:
		'finds compatible releases that provide the required root and subpath exports',
	consumer: {
		manifest: {
			name: 'bundle',
			version: '2.0.0',
			exports: { '.': { import: './index.mjs' } },
			dependencies: {
				'@wordpress/components': '^1.2.0',
				'@wordpress/icons': '^1.0.0',
				react: '^18.0.0',
			},
			optionalDependencies: { '@wordpress/unused': '^1.0.0' },
			peerDependencies: { '@types/react': '^18.0.0' },
		},
		files: {
			'index.mjs': `
				import { Button as Control } from '@wordpress/components';
				import * as components from '@wordpress/components';
				import { createIcon } from '@wordpress/components/icons';
				import { privateIcon } from '@wordpress/components/private';
				import { logo } from '@wordpress/icons';
				import { createElement } from 'react';
				const alias = components;
				if (components.Optional) alias['Optional']();
				if (alias['Alternative']) components.Alternative();
				export const App = () => createElement(Control, {}, createIcon(), privateIcon, logo);
				throw new Error('The package must never execute.');
			`,
		},
	},
	bundledRequests: [ '@wordpress/components/private', '@wordpress/icons' ],
	provider: {
		name: '@wordpress/components',
		exports: {
			'.': { types: './index.d.mts', import: './index.mjs' },
			'./icons': './icons.mjs',
		},
		files: {
			'index.mjs': 'export const Button = () => null;',
			'index.d.mts': 'export declare const Button: () => void;',
		},
	},
	releases: {
		'1.0.0': {
			expected: {
				status: 'fail',
				reason: 'Missing JavaScript entrypoint @wordpress/components/icons.',
			},
		},
		'1.1.0-beta.1': { expected: 'prerelease' },
		'1.1.0': { files: icons, expected: { status: 'pass' } },
		'1.2.0': { files: icons, expected: { status: 'pass' } },
		'1.3.0': {
			files: { 'icons.mjs': 'export const replacement = () => null;' },
			expected: {
				status: 'fail',
				reason: '@wordpress/components/icons is missing createIcon.',
			},
		},
		'1.4.0': { files: icons, expected: { status: 'pass' } },
		'1.5.0': {
			files: {
				...icons,
				'index.mjs': 'export const replacement = () => null;',
			},
			expected: {
				status: 'fail',
				reason: '@wordpress/components is missing Button.',
			},
		},
		'1.6.0': {
			files: { ...icons, 'index.mjs': "export * from './unknown.mjs';" },
			expected: {
				status: 'unverified',
				reason: 'Could not resolve wildcard re-export ./unknown.mjs.',
			},
		},
	},
	requires: [
		{
			request: '@wordpress/components',
			requiredPublicExports: [ 'Button' ],
		},
		{
			request: '@wordpress/components/icons',
			requiredPublicExports: [ 'createIcon' ],
		},
	],
	minimumVerified: '1.1.0',
	suggestedPeerRange: '>=1.1.0 <=1.2.0 || 1.4.0',
};
