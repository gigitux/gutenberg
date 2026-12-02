import type { Manifest } from '../../lib/npm-artifacts.ts';
import type { PackageReport, ReleaseCheck } from '../../lib/report.ts';

type Artifact = Manifest & { source: string };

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
