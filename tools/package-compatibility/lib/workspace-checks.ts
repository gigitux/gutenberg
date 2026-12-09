import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import semver from 'semver';
import { readAllowlist } from './allowlist.ts';
import type { Allowlist } from './allowlist.ts';
import { createConsumerRequirementsScanner } from './analysis/consumer-requirements.ts';
import { readBindings } from './analysis/import-visitor.ts';
import { analyzeProvider } from './analysis/provider.ts';
import { isWordPressPackageName } from './package-name.ts';
import { getDependencyRequirements } from './peer-ranges.ts';
import { createReleaseChecks } from './release-checks.ts';
import { evaluateRequirements } from './rules/index.ts';
import type {
	ArtifactStore,
	Manifest,
	PackageArtifact,
} from './npm-artifacts.ts';
import type { ConsumerRequirements, ReleaseCheck, Verdict } from './report.ts';
import type { ProviderLookup } from './compatibility.ts';

type CheckTarget = {
	consumer: string;
	version: string;
	manifestPath: string;
	peer?: string;
	range?: string;
	check: 'declared-range' | 'workspace-provider' | 'released-consumer';
};

export type WorkspaceCheck = CheckTarget &
	Verdict & {
		releases?: ReleaseCheck[];
		skippedReleases?: number;
	};

type ReleaseChecks = ReturnType< typeof createReleaseChecks >;

export function readWorkspaces( directory: string ) {
	return readdirSync( directory, { withFileTypes: true } )
		.filter( ( entry ) => entry.isDirectory() )
		.map( ( entry ) => join( directory, entry.name ) )
		.filter( ( workspace ) =>
			existsSync( join( workspace, 'package.json' ) )
		)
		.map( ( workspace ): PackageArtifact => {
			const path = join( workspace, 'package.json' );
			const manifest: Manifest = JSON.parse(
				readFileSync( path, 'utf8' )
			);
			if (
				typeof manifest?.name !== 'string' ||
				typeof manifest.version !== 'string'
			) {
				throw new Error(
					`Expected a package name and version in ${ path }.`
				);
			}
			return { directory: workspace, manifest };
		} )
		.filter(
			( { manifest } ) =>
				! manifest.private && isWordPressPackageName( manifest.name )
		);
}

function errorMessage( error: unknown ) {
	return error instanceof Error ? error.message : String( error );
}

function readRequirements(
	{ directory, manifest }: PackageArtifact,
	dependencies: ReadonlySet< string >,
	bundledRequests: ReadonlySet< string >,
	allowlist: Allowlist
) {
	const entrypoints = [ manifest.name ];
	for ( const request of bundledRequests ) {
		if (
			request.startsWith( `${ manifest.name }/` ) &&
			manifest.exports &&
			Object.hasOwn(
				manifest.exports,
				`.${ request.slice( manifest.name.length ) }`
			)
		) {
			entrypoints.push( request );
		}
	}
	const { requirements, skippedPaths } = createConsumerRequirementsScanner(
		directory,
		manifest,
		dependencies,
		bundledRequests,
		readBindings,
		entrypoints
	).scan( allowlist.get( manifest.name ) );
	return {
		dependencies: getDependencyRequirements( requirements ),
		skippedPaths,
	};
}

function usesKnownNames( requirement: ConsumerRequirements ) {
	return (
		requirement.requiredPublicExports.length > 0 ||
		!! requirement.requiredPrivateMembers?.length
	);
}

function scanRequirements(
	artifact: PackageArtifact,
	names: ReadonlySet< string >,
	bundledRequests: ReadonlySet< string >,
	allowlist: Allowlist,
	target: CheckTarget,
	checks: WorkspaceCheck[]
) {
	try {
		const scan = readRequirements(
			artifact,
			names,
			bundledRequests,
			allowlist
		);
		for ( const path of scan.skippedPaths ) {
			checks.push( {
				...target,
				status: 'unverified',
				reason: `Skipped ${ path.relativePath }. ${ path.reason }`,
			} );
		}
		return scan.dependencies;
	} catch ( error ) {
		checks.push( {
			...target,
			status: 'unverified',
			reason: errorMessage( error ),
		} );
		return [];
	}
}

async function checkDeclaredRange(
	peer: string,
	range: semver.Range,
	known: ConsumerRequirements[],
	releases: ReleaseChecks,
	target: CheckTarget,
	checks: WorkspaceCheck[],
	{
		maxReleases,
		unknownReason,
	}: { maxReleases?: number; unknownReason?: string }
) {
	const { checked, skippedReleases } = await releases.checkRange(
		peer,
		known,
		range,
		maxReleases
	);
	const coverage = { ...target, releases: checked, skippedReleases };
	const failure = checked.find( ( result ) => result.status === 'fail' );
	const unverified = checked.find(
		( result ) => result.status === 'unverified'
	);
	if ( failure ) {
		checks.push( {
			...coverage,
			status: 'fail',
			reason: `The peer range admits ${ failure.version }. ${ failure.reason } Update the peer range or use an API available in that release.`,
		} );
	}
	if ( unknownReason || unverified || ! checked.length || skippedReleases ) {
		const reasons = unknownReason ? [ unknownReason ] : [];
		if ( unverified ) {
			reasons.push(
				`Could not verify ${ unverified.version }. ${ unverified.reason }`
			);
		}
		if ( ! checked.length ) {
			reasons.push( 'The range admits no published stable release.' );
		}
		if ( skippedReleases ) {
			reasons.push(
				`Checked ${ checked.length } stable releases and left ${ skippedReleases } unchecked.`
			);
		}
		checks.push( {
			...coverage,
			status: 'unverified',
			reason: reasons.join( ' ' ),
		} );
	} else if ( ! failure ) {
		checks.push( { ...coverage, status: 'pass' } );
	}
}

function checkProvider(
	known: ConsumerRequirements[],
	lookup: ProviderLookup
): Verdict {
	try {
		return evaluateRequirements( known, lookup );
	} catch ( error ) {
		return { status: 'unverified', reason: errorMessage( error ) };
	}
}

function individualRequirements( requirements: ConsumerRequirements[] ) {
	return requirements.flatMap(
		( { request, requiredPublicExports, requiredPrivateMembers = [] } ) => [
			...requiredPublicExports.map( ( name ) => ( {
				request,
				requiredPublicExports: [ name ],
			} ) ),
			...requiredPrivateMembers.map( ( name ) => ( {
				request,
				requiredPublicExports: [],
				requiredPrivateMembers: [ name ],
			} ) ),
		]
	);
}

async function checkProviderChange(
	peer: string,
	known: ConsumerRequirements[],
	lookup: ProviderLookup,
	releases: ReleaseChecks
): Promise< Verdict > {
	const candidate = checkProvider( known, lookup );
	if ( candidate.status === 'pass' ) {
		return candidate;
	}
	const reason = `The PR build of ${ peer } does not satisfy this consumer.`;
	let previousFailure: string | undefined;
	// An existing missing API must not hide a different API removed by this PR.
	for ( const required of individualRequirements( known ) ) {
		const verdict = checkProvider( [ required ], lookup );
		if ( verdict.status !== 'fail' ) {
			continue;
		}
		const previous = await releases.checkLatest( peer, [ required ] );
		if ( previous?.status === 'pass' ) {
			return {
				status: 'fail',
				reason: `${ reason } ${ verdict.reason } npm release ${ previous.version } passed.`,
			};
		}
		if ( previous?.status === 'fail' ) {
			previousFailure = previous.version;
		}
	}
	if ( candidate.status === 'unverified' ) {
		return candidate;
	}
	const comparison = previousFailure
		? ` npm release ${ previousFailure } also lacks a required API.`
		: '';
	return {
		status: 'unverified',
		reason: `${ reason } ${ candidate.reason } Could not establish a regression against the latest published provider.${ comparison }`,
	};
}

async function checkReleasedConsumer(
	store: ArtifactStore,
	target: CheckTarget,
	changedPeers: ReadonlySet< string >,
	peers: Record< string, string >,
	providerLookups: ReadonlyMap< string, ProviderLookup >,
	releases: ReleaseChecks,
	bundledRequests: ReadonlySet< string >,
	allowlist: Allowlist,
	checks: WorkspaceCheck[]
) {
	let versions: string[];
	try {
		const packument = await store.registry( target.consumer );
		const latest = semver.maxSatisfying(
			Object.keys( packument.versions ),
			'*'
		);
		const baseline = packument[ 'dist-tags' ]?.[ 'wp-6.9' ];
		versions = [
			...new Set(
				[ latest, baseline ].filter(
					( version ): version is string =>
						!! version &&
						!! semver.valid( version ) &&
						! semver.prerelease( version )
				)
			),
		];
	} catch ( error ) {
		checks.push( {
			...target,
			status: 'unverified',
			reason: errorMessage( error ),
		} );
		return;
	}
	if ( ! versions.length ) {
		checks.push( {
			...target,
			status: 'unverified',
			reason: 'The consumer has no published stable release to check.',
		} );
	}
	for ( const version of versions ) {
		const released = { ...target, version };
		let artifact;
		try {
			artifact = await store.package( target.consumer, version );
		} catch ( error ) {
			checks.push( {
				...released,
				status: 'unverified',
				reason: errorMessage( error ),
			} );
			continue;
		}
		const requirements = scanRequirements(
			artifact,
			changedPeers,
			bundledRequests,
			allowlist,
			released,
			checks
		);
		for ( const [ peer, { requires, unknownReason } ] of requirements ) {
			const pair = { ...released, peer, range: peers[ peer ] };
			if ( unknownReason ) {
				checks.push( {
					...pair,
					status: 'unverified',
					reason: unknownReason,
				} );
			}
			const known = requires.filter( usesKnownNames );
			const lookup = providerLookups.get( peer );
			if ( ! known.length || ! lookup ) {
				continue;
			}
			const candidate = await checkProviderChange(
				peer,
				known,
				lookup,
				releases
			);
			if ( candidate.status !== 'pass' || ! unknownReason ) {
				checks.push( { ...pair, ...candidate } );
			}
		}
	}
}

export async function checkWorkspacePeers(
	store: ArtifactStore,
	workspaces: PackageArtifact[],
	changedDirectories: ReadonlySet< string >,
	bundledRequests: ReadonlySet< string >,
	{
		allowlist = readAllowlist(),
		maxReleases,
	}: { allowlist?: Allowlist; maxReleases?: number } = {}
): Promise< WorkspaceCheck[] > {
	const checks: WorkspaceCheck[] = [];
	const providerLookups = new Map(
		workspaces
			.filter( ( { directory } ) => changedDirectories.has( directory ) )
			.map( ( { directory, manifest } ) => [
				manifest.name,
				analyzeProvider( directory, manifest ),
			] )
	);
	const releases = createReleaseChecks(
		store,
		analyzeProvider,
		evaluateRequirements
	);

	for ( const workspace of workspaces ) {
		const { directory, manifest } = workspace;
		const changed = changedDirectories.has( directory );
		const peers = manifest.peerDependencies ?? {};
		const direct = bundledRequests.has( manifest.name )
			? { ...manifest.dependencies, ...manifest.optionalDependencies }
			: {};
		const affected = new Set(
			[ ...Object.keys( peers ), ...Object.keys( direct ) ].filter(
				( name ) =>
					isWordPressPackageName( name ) &&
					( changed || providerLookups.has( name ) )
			)
		);
		if ( ! affected.size ) {
			continue;
		}
		const consumer = {
			consumer: manifest.name,
			version: manifest.version,
			manifestPath: join( directory, 'package.json' ),
		};
		const declared = { ...consumer, check: 'declared-range' as const };
		const requirements = scanRequirements(
			workspace,
			affected,
			bundledRequests,
			allowlist,
			declared,
			checks
		);
		for ( const [ peer, { requires, unknownReason } ] of requirements ) {
			const range = peers[ peer ];
			const target = { ...declared, peer, range };
			if ( range === undefined ) {
				checks.push( {
					...target,
					status: 'unverified',
					reason: [
						'The runtime dependency has no declared WordPress peer range.',
						unknownReason,
					]
						.filter( Boolean )
						.join( ' ' ),
				} );
				continue;
			}
			const parsed = semver.validRange( range );
			if ( parsed === null ) {
				checks.push( {
					...target,
					status: 'fail',
					reason: 'Use a valid semver range in peerDependencies.',
				} );
				continue;
			}
			const known = requires.filter( usesKnownNames );
			if ( changed && known.length ) {
				await checkDeclaredRange(
					peer,
					new semver.Range( range ),
					known,
					releases,
					target,
					checks,
					{ maxReleases, unknownReason }
				);
			} else if ( unknownReason ) {
				checks.push( {
					...target,
					status: 'unverified',
					reason: unknownReason,
				} );
			}
			const provider = providerLookups.get( peer );
			if ( provider && known.length ) {
				const verdict = await checkProviderChange(
					peer,
					known,
					provider,
					releases
				);
				if ( verdict.status !== 'pass' || ! unknownReason ) {
					checks.push( {
						...target,
						check: 'workspace-provider',
						...verdict,
					} );
				}
			}
		}
		const changedPeers = new Set(
			Object.keys( peers ).filter( ( name ) =>
				providerLookups.has( name )
			)
		);
		if ( changedPeers.size ) {
			await checkReleasedConsumer(
				store,
				{ ...consumer, check: 'released-consumer' },
				changedPeers,
				peers,
				providerLookups,
				releases,
				bundledRequests,
				allowlist,
				checks
			);
		}
	}
	return checks;
}
