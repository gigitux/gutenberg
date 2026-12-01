import { readDependencyExtraction } from './dependency-extraction.ts';
import { latestStableVersion } from './npm-artifacts.ts';
import type { ArtifactStore } from './npm-artifacts.ts';
import { checkPeerRanges } from './peer-ranges.ts';
import type { PackageReport, PackageVersion } from './peer-ranges.ts';
import type { ExportCache } from './release-checks.ts';

export type BundledPackageReport =
	| PackageReport
	| { name: string; version?: string; dependencies: []; error: string };

export type BundledReport = {
	extractor: PackageVersion;
	packages: BundledPackageReport[];
	unmatchedDependencies: string[];
};

export async function checkBundledPeerRanges(
	store: ArtifactStore,
	selected: string[],
	onReport: ( report: BundledPackageReport ) => void
): Promise< BundledReport > {
	const { extractor, bundledPackages, bundledRequests } =
		await readDependencyExtraction( store );

	const packages: BundledPackageReport[] = [];
	const exportCache: ExportCache = new Map();
	for ( const name of bundledPackages ) {
		let packageVersion: string | undefined;
		let report: BundledPackageReport;
		try {
			packageVersion = await latestStableVersion( store, name );
			report = await checkPeerRanges(
				store,
				{ name, version: packageVersion },
				selected,
				{
					bundledRequests,
					matchDeclaredOnly: true,
					exportCache,
				}
			);
		} catch ( error ) {
			report = {
				name,
				version: packageVersion,
				dependencies: [],
				error: error instanceof Error ? error.message : String( error ),
			};
		}
		packages.push( report );
		onReport( report );
	}
	const matched = new Set(
		packages.flatMap( ( item ) =>
			item.dependencies.map( ( dependency ) => dependency.name )
		)
	);
	const unmatchedDependencies = [ ...new Set( selected ) ]
		.filter( ( name ) => ! matched.has( name ) )
		.sort();
	return {
		extractor,
		packages,
		unmatchedDependencies,
	};
}
