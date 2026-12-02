import { expect, it } from 'vitest';
import { summarizeReleases } from '../lib/peer-range-summary.ts';
import type { DependencyReport } from '../lib/report.ts';

it( 'preserves gaps in the range and reports uncertainty about earlier releases', () => {
	const report: DependencyReport = {
		name: '@wordpress/example',
		status: 'unverified',
		requires: [],
		checked: [
			{
				version: '1.0.0',
				status: 'unverified',
				reason: 'Missing entrypoint metadata.',
			},
			{ version: '1.1.0', status: 'pass' },
			{ version: '1.2.0', status: 'pass' },
			{ version: '1.3.0', status: 'fail', reason: 'Missing API.' },
			{ version: '1.4.0', status: 'pass' },
		],
	};
	summarizeReleases( report );
	expect( report ).toMatchObject( {
		status: 'unverified',
		minimumVerified: '1.1.0',
		suggestedPeerRange: '>=1.1.0 <=1.2.0 || 1.4.0',
	} );
} );
