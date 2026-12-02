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

	async function checkAll(
		dependency: string,
		requires: ConsumerRequirements[]
	) {
		const packument = await store.registry( dependency );
		const versions = Object.keys( packument.versions )
			.filter(
				( version ) =>
					semver.valid( version ) && ! semver.prerelease( version )
			)
			.sort( semver.compare );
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

	return { checkLatest, checkAll };
}
