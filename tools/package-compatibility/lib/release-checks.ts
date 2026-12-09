import semver from 'semver';
import type { ProviderLookup } from './compatibility.ts';
import type { ReleaseCheck, ConsumerRequirements, Verdict } from './report.ts';
import type { ArtifactStore, Manifest } from './npm-artifacts.ts';

export function createReleaseChecks(
	store: ArtifactStore,
	analyzeProvider: ( root: string, manifest: Manifest ) => ProviderLookup,
	evaluateRequirements: (
		requires: ConsumerRequirements[],
		lookup: ProviderLookup
	) => Verdict
) {
	// Allowlist trials check the newest release before the full version scan.
	// Keep only those providers, so historical projects can be garbage collected.
	const latestProviders = new Map< string, ProviderLookup >();

	async function checkVersion(
		dependency: string,
		version: string,
		requires: ConsumerRequirements[],
		retain = false
	): Promise< ReleaseCheck > {
		try {
			const key = `${ dependency }@${ version }`;
			let lookup = latestProviders.get( key );
			if ( ! lookup ) {
				const artifact = await store.package( dependency, version );
				lookup = analyzeProvider(
					artifact.directory,
					artifact.manifest
				);
				if ( retain ) {
					latestProviders.set( key, lookup );
				}
			}
			return { version, ...evaluateRequirements( requires, lookup ) };
		} catch ( error ) {
			return {
				version,
				status: 'unverified',
				reason:
					error instanceof Error ? error.message : String( error ),
			};
		}
	}

	async function checkLatest(
		dependency: string,
		requires: ConsumerRequirements[]
	) {
		const { versions } = await store.registry( dependency );
		const latest = semver.maxSatisfying( Object.keys( versions ), '*' );
		return latest
			? checkVersion( dependency, latest, requires, true )
			: undefined;
	}

	async function checkVersions(
		dependency: string,
		requires: ConsumerRequirements[],
		versions: string[]
	) {
		const checked: ReleaseCheck[] = [];
		const batchSize = 8;
		for ( let offset = 0; offset < versions.length; offset += batchSize ) {
			const batch = versions.slice( offset, offset + batchSize );
			const checks = await Promise.all(
				batch.map( ( version ) =>
					checkVersion( dependency, version, requires )
				)
			);
			checked.push( ...checks );
		}
		return checked;
	}

	async function stableVersions( dependency: string ) {
		const { versions } = await store.registry( dependency );
		return Object.keys( versions )
			.filter(
				( version ) =>
					semver.valid( version ) && ! semver.prerelease( version )
			)
			.sort( semver.compare );
	}

	async function checkAll(
		dependency: string,
		requires: ConsumerRequirements[]
	) {
		return checkVersions(
			dependency,
			requires,
			await stableVersions( dependency )
		);
	}

	async function checkRange(
		dependency: string,
		requires: ConsumerRequirements[],
		range: semver.Range,
		maxReleases?: number
	) {
		const versions = ( await stableVersions( dependency ) ).filter(
			( version ) => range.test( version )
		);
		let selected = versions;
		if ( maxReleases !== undefined && versions.length > maxReleases ) {
			const sample = new Set< string >();
			for ( const clause of range.set ) {
				const minimum = versions.find( ( version ) =>
					clause.every( ( comparator ) => comparator.test( version ) )
				);
				if ( minimum ) {
					sample.add( minimum );
				}
			}
			for ( const version of versions.toReversed() ) {
				if ( sample.size >= maxReleases ) {
					break;
				}
				sample.add( version );
			}
			selected = versions.filter( ( version ) => sample.has( version ) );
		}
		return {
			checked: await checkVersions( dependency, requires, selected ),
			skippedReleases: versions.length - selected.length,
		};
	}

	return { checkLatest, checkAll, checkRange };
}
