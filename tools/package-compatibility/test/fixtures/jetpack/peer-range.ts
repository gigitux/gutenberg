import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import type { RegressionFixture } from '../types.ts';

const require = createRequire( import.meta.url );
const semverUrl = JSON.stringify(
	pathToFileURL( require.resolve( 'semver' ) ).href
);
const checkPeer = `
	const { default: semver } = await import( ${ semverUrl } );
	const { peerDependencies } = JSON.parse( readFileSync( manifestPath, 'utf8' ) );
	const provider = JSON.parse( readFileSync( './theme/package.json', 'utf8' ) );
	if ( ! semver.satisfies( provider.version, peerDependencies[ provider.name ] ) ) {
		throw Error( 'Unmet peer @wordpress/theme@' + provider.version );
	}
	await import( entry );
`;
const bundleSource = `import postcssDsTokenFallbacks from '@wordpress/theme/postcss-plugins/postcss-ds-token-fallbacks'; export const plugin = postcssDsTokenFallbacks();`;

// https://github.com/Automattic/jetpack/pull/51654
export const peerRange: RegressionFixture = {
	name: 'The theme plugin works even when the declared peer range rejects its version',
	artifacts: {
		bundle: {
			name: '@wordpress/build',
			version: '0.22.0',
			peerDependencies: { '@wordpress/theme': '>=0.8.0 <2.0.0' },
			source: bundleSource,
		},
		widened: {
			name: '@wordpress/build',
			version: '0.22.1',
			peerDependencies: { '@wordpress/theme': '>=0.8.0 <3.0.0' },
			source: bundleSource,
		},
		theme: {
			name: '@wordpress/theme',
			version: '2.0.0',
			exports: {
				'.': './index.mjs',
				'./postcss-plugins/postcss-ds-token-fallbacks': './index.mjs',
			},
			source: 'export default () => ( {} );',
		},
	},
	scans: [
		{
			bundle: 'bundle',
			expected: [
				{
					name: '@wordpress/theme',
					status: 'verified',
					existingPeerRange: '>=0.8.0 <2.0.0',
					releases: { '2.0.0': 'pass' },
				},
			],
		},
	],
	runs: [
		{
			name: 'the narrow range rejects Theme 2 before loading the build plugin',
			providers: [ 'theme' ],
			source: `const manifestPath = './bundle/package.json'; const entry = './bundle/index.mjs'; ${ checkPeer }`,
			error: 'Unmet peer @wordpress/theme@2.0.0',
		},
		{
			name: 'the wider range allows the compatible plugin',
			providers: [ 'theme' ],
			source: `const manifestPath = './widened/package.json'; const entry = './widened/index.mjs'; ${ checkPeer }`,
		},
	],
};
