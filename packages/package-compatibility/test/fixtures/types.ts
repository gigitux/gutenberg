import type { Manifest } from '../../lib/npm-artifacts.ts';
import type { PackageReport } from '../../lib/peer-ranges.ts';
import type { ReleaseCheck } from '../../lib/release-checks.ts';

type Artifact = Omit< Manifest, 'module' > & { source: string };

type ExpectedDependency = {
	name: string;
	status: PackageReport[ 'dependencies' ][ number ][ 'status' ];
	existingPeerRange?: string;
	releases: Record< string, ReleaseCheck[ 'status' ] >;
};

export type RegressionFixture = {
	name: string;
	artifacts: Record< string, Artifact >;
	scans: { bundle: string; expected: ExpectedDependency[] }[];
	runs: {
		name: string;
		providers: string[];
		source: string;
		error?: string;
	}[];
};
