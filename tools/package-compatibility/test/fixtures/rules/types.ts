import type { Manifest } from '../../../lib/npm-artifacts.ts';
import type { ConsumerRequirements, Verdict } from '../../../lib/report.ts';

type Files = Record< string, string >;

export type RuleFixture = {
	description: string;
	consumer: { manifest: Manifest; files: Files };
	bundledRequests?: string[];
	provider: { name: string; exports: Manifest[ 'exports' ]; files?: Files };
	releases: Record<
		string,
		{ files?: Files; expected: Verdict | 'prerelease' }
	>;
	requires: ConsumerRequirements[];
	minimumVerified: string;
	suggestedPeerRange: string;
};
