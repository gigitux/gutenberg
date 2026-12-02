import type { RuleFixture } from './types.ts';

const operations = `
	import { __dangerousOptInToUnstableAPIsOnlyForCoreModules as optIn } from '@wordpress/private-apis';
	const { lock, unlock } = optIn('consent', 'package');
	export { lock, unlock };
`;

function registration( code: string ) {
	return `
		import { lock as importedLock } from './lock-unlock.mjs';
		const register = importedLock;
		function unrelated(lock) { lock(controls, { Shadowed }); }
		const controls = {};
		${ code }
		throw new Error('The package must never execute.');
	`;
}

const complete =
	'register(controls, { Badge, Button, ValidatedToggleControl });';
const missing = {
	files: {
		'private.mjs': registration( 'register(controls, { Badge, Button });' ),
	},
	expected: {
		status: 'fail',
		reason: '@wordpress/components/controls does not register ValidatedToggleControl in its lock() call.',
	},
} as const;

export const privateMemberFixture: RuleFixture = {
	description: 'checks locked members without requiring a privateApis export',
	consumer: {
		manifest: {
			name: 'bundle',
			version: '2.0.0',
			exports: './index.mjs',
			dependencies: { '@wordpress/components': '^1.1.0' },
		},
		files: {
			'lock-unlock.mjs': operations,
			'index.mjs': `
				import { privateApis as controls } from '@wordpress/components/controls';
				import * as components from '@wordpress/components/controls';
				import { privateApis as icons } from '@wordpress/components/icons';
				import { unlock } from './lock-unlock.mjs';
				const alias = components;
				const { ['ValidatedToggleControl']: Toggle } = unlock(controls);
				export const App = () => [ Toggle, unlock(alias.privateApis).Button, unlock(components['privateApis'])['Badge'], unlock(icons).Icon ];
				throw new Error('The package must never execute.');
			`,
		},
	},
	provider: {
		name: '@wordpress/components',
		exports: { './controls': './index.mjs', './icons': './icons.mjs' },
		files: {
			'index.mjs': "import './private.mjs';",
			'lock-unlock.mjs': operations,
			'private.mjs': registration( complete ),
			'icons.mjs': registration( 'register(controls, { Icon });' ),
		},
	},
	releases: {
		'1.0.0': missing,
		'1.1.0': { expected: { status: 'pass' } },
		'1.2.0': missing,
		'1.3.0': {
			files: {
				'private.mjs': registration(
					'register(controls, { Badge, Button, [unknown]: ValidatedToggleControl });'
				),
			},
			expected: {
				status: 'unverified',
				reason: 'Found a nonliteral private API name.',
			},
		},
		'1.4.0': {
			files: {
				'private.mjs': registration(
					'const members = { ["Badge"]: Badge, Button, ValidatedToggleControl }; register(controls, members);'
				),
			},
			expected: { status: 'pass' },
		},
		'1.5.0': {
			files: {
				'private.mjs': registration(
					complete + ' register(controls, { Badge });'
				),
			},
			expected: {
				status: 'unverified',
				reason: 'Found multiple private API lock() calls.',
			},
		},
		'1.6.0': {
			files: {
				'index.mjs': "import './private.mjs'; import './missing.mjs';",
				'missing.d.mts': 'export {};',
			},
			expected: {
				status: 'unverified',
				reason: 'Could not resolve ./missing.mjs in index.mjs.',
			},
		},
	},
	requires: [
		{
			request: '@wordpress/components/controls',
			requiredPublicExports: [],
			requiredPrivateMembers: [
				'Badge',
				'Button',
				'ValidatedToggleControl',
			],
		},
		{
			request: '@wordpress/components/icons',
			requiredPublicExports: [],
			requiredPrivateMembers: [ 'Icon' ],
		},
	],
	minimumVerified: '1.1.0',
	suggestedPeerRange: '1.1.0 || 1.4.0',
};
