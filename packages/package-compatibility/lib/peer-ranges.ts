import semver from 'semver';
import {
	dependencyName,
	isWordPressPackageName,
} from './analysis/module-resolution.ts';
import { readPackageImports } from './analysis/package-imports.ts';
import { privateApiOptInName } from './analysis/private-apis.ts';
import type { ArtifactStore, PackageArtifact } from './npm-artifacts.ts';
import { checkDependencyReleases } from './release-checks.ts';
import type { ReleaseCheck, RequiredExports } from './release-checks.ts';

type DependencyReport = {
	name: string;
	declaredRange?: string;
	existingPeerRange?: string;
	requires: RequiredExports[];
	checked: ReleaseCheck[];
	status: 'verified' | 'incompatible' | 'unverified';
	minimumVerified?: string;
	suggestedPeerRange?: string;
	reason?: string;
};
export type PackageVersion = { name: string; version: string };

export type PackageReport = PackageVersion & {
	dependencies: DependencyReport[];
	reason?: string;
};

type PeerRangeOptions = {
	bundledRequests: ReadonlySet< string >;
	checkDeclaredRanges?: boolean;
	maxReleases?: number;
};

export async function checkPeerRanges(
	store: ArtifactStore,
	{ name, version }: PackageVersion,
	selected: string[],
	options: PeerRangeOptions
): Promise< PackageReport > {
	const bundled = await store.package( name, version );
	return analyzePeerRanges( store, bundled, selected, options );
}

export async function analyzePeerRanges(
	store: ArtifactStore,
	{ directory, manifest }: PackageArtifact,
	selected: string[],
	{
		bundledRequests,
		checkDeclaredRanges = false,
		maxReleases,
	}: PeerRangeOptions
): Promise< PackageReport > {
	const { name, version } = manifest;
	const direct = {
		...manifest.dependencies,
		...manifest.optionalDependencies,
	};
	const peers = manifest.peerDependencies ?? {};
	const dependencies = new Set(
		( checkDeclaredRanges
			? Object.keys( peers )
			: [ ...Object.keys( direct ), ...Object.keys( peers ) ]
		).filter( isWordPressPackageName )
	);
	const names = [
		...new Set( selected.length ? selected : dependencies ),
	].sort();
	for ( const dependency of names ) {
		if ( ! dependencies.has( dependency ) ) {
			throw new Error(
				`${ dependency } is not declared by ${ name }@${ version }.`
			);
		}
	}
	if ( ! names.length ) {
		return { name, version, dependencies: [] };
	}
	let imports;
	try {
		imports = readPackageImports(
			directory,
			manifest,
			new Set( names ),
			bundledRequests
		);
	} catch ( error ) {
		if ( ! checkDeclaredRanges ) {
			throw error;
		}
		return {
			name,
			version,
			dependencies: [],
			reason: error instanceof Error ? error.message : String( error ),
		};
	}
	const results: DependencyReport[] = [];
	for ( const dependency of names ) {
		const used = [ ...imports ].filter(
			( [ request ] ) => dependencyName( request ) === dependency
		);
		if ( ! used.length ) {
			if ( selected.length ) {
				throw new Error(
					`${ name }@${ version } has no extracted JavaScript imports of ${ dependency }.`
				);
			}
			continue;
		}
		const result: DependencyReport = {
			name: dependency,
			declaredRange: direct[ dependency ],
			existingPeerRange: peers[ dependency ],
			requires: used.map( ( [ request, requirement ] ) => ( {
				request,
				names: [ ...requirement.names ].sort(),
				...( requirement.privateMembers.size && {
					privateMembers: [ ...requirement.privateMembers ].sort(),
				} ),
			} ) ),
			checked: [],
			status: 'unverified',
		};
		results.push( result );
		const range = checkDeclaredRanges
			? semver.validRange( peers[ dependency ] )
			: undefined;
		if ( range === null ) {
			result.status = 'incompatible';
			result.reason = 'Use a valid semver range in peerDependencies.';
			continue;
		}
		if (
			used.some(
				( [ , requirement ] ) =>
					requirement.unknown ||
					! requirement.names.size ||
					requirement.names.has( privateApiOptInName )
			)
		) {
			result.reason =
				'The bundle uses private APIs, side effects, or an import whose required exports could not be determined statically.';
			continue;
		}
		try {
			result.checked = await checkDependencyReleases(
				store,
				dependency,
				result.requires,
				{ range, maxReleases }
			);
		} catch ( error ) {
			if ( checkDeclaredRanges ) {
				throw error;
			}
			result.reason =
				error instanceof Error ? error.message : String( error );
			continue;
		}
		if ( checkDeclaredRanges ) {
			validateDeclaredRange( result );
		} else {
			summarizeReleases( result );
		}
	}
	return { name, version, dependencies: results };
}

function validateDeclaredRange( result: DependencyReport ) {
	const failure = result.checked.find( ( check ) => check.status === 'fail' );
	if ( failure ) {
		result.status = 'incompatible';
		result.reason = `The range admits ${ failure.version }, which lacks required APIs. ${ failure.reason } Update peerDependencies or use a compatible API.`;
		return;
	}
	const unverified = result.checked.find(
		( check ) => check.status === 'unverified'
	);
	if ( unverified ) {
		result.reason = `Could not verify ${ unverified.version }. ${ unverified.reason }`;
	} else if ( ! result.checked.length ) {
		result.reason = 'The range admits no published stable release.';
	} else {
		result.status = 'verified';
	}
}

function summarizeReleases( result: DependencyReport ) {
	const first = result.checked.findIndex(
		( check ) => check.status === 'pass'
	);
	if ( first === -1 ) {
		if (
			result.checked.length &&
			result.checked.every( ( check ) => check.status === 'fail' )
		) {
			result.status = 'incompatible';
			result.reason =
				'None of the checked stable releases provide all required APIs.';
		} else {
			result.reason =
				'Could not verify a stable release that provides all required APIs.';
		}
		return;
	}
	const ranges = [];
	for ( let index = first; index < result.checked.length; index++ ) {
		if ( result.checked[ index ].status !== 'pass' ) {
			continue;
		}
		const lower = result.checked[ index ].version;
		while ( result.checked[ index + 1 ]?.status === 'pass' ) {
			index++;
		}
		const upper = result.checked[ index ].version;
		ranges.push( lower === upper ? lower : `>=${ lower } <=${ upper }` );
	}
	result.minimumVerified = result.checked[ first ].version;
	result.suggestedPeerRange = ranges.join( ' || ' );
	if (
		result.checked
			.slice( 0, first )
			.some( ( check ) => check.status === 'unverified' )
	) {
		result.reason =
			'An older release could not be checked. This is the oldest verified version.';
	} else {
		result.status = 'verified';
	}
}
