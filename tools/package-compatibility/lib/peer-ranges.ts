import { isDeepStrictEqual } from 'node:util';
import { readBindings } from './analysis/import-visitor.ts';
import { evaluateRequirements, releaseRules } from './rules/index.ts';
import { readAllowlist } from './allowlist.ts';
import type { Allowlist } from './allowlist.ts';
import { dependencyName, isWordPressPackageName } from './package-name.ts';
import { createConsumerRequirementsScanner } from './analysis/consumer-requirements.ts';
import type { ArtifactStore } from './npm-artifacts.ts';
import { createReleaseChecks } from './release-checks.ts';
import { analyzeProvider } from './analysis/provider.ts';
import { summarizeReleases } from './peer-range-summary.ts';
import type {
	AllowlistIssue,
	ConsumerRequirements,
	DependencyReport,
	PackageReport,
	PackageVersion,
	SkippedPath,
} from './report.ts';
import type { ImportRequirement } from './compatibility.ts';

type ReleaseChecks = ReturnType< typeof createReleaseChecks >;

type PackageImports = Map< string, ImportRequirement >;

export async function checkPeerRanges(
	store: ArtifactStore,
	{ name, version }: PackageVersion,
	{
		bundledRequests,
		allowlist = readAllowlist(),
	}: { bundledRequests: ReadonlySet< string >; allowlist?: Allowlist }
): Promise< PackageReport > {
	const bundled = await store.package( name, version );
	const manifest = bundled.manifest;
	const direct = {
		...manifest.dependencies,
		...manifest.optionalDependencies,
	};
	const peers = manifest.peerDependencies ?? {};
	const dependencies = new Set(
		[ ...Object.keys( direct ), ...Object.keys( peers ) ].filter(
			isWordPressPackageName
		)
	);
	const paths = allowlist.get( name );
	if ( ! dependencies.size && ! paths?.size ) {
		return { name, version, dependencies: [] };
	}
	const { scan } = createConsumerRequirementsScanner(
		bundled.directory,
		manifest,
		dependencies,
		bundledRequests,
		readBindings
	);
	const { requirements: imports, skippedPaths } = scan( paths );
	const releases = createReleaseChecks(
		store,
		analyzeProvider,
		evaluateRequirements
	);
	const staleAllowlist = paths?.size
		? await findStaleAllowlistEntries(
				releases,
				name,
				paths,
				imports,
				skippedPaths,
				scan
			)
		: [];
	const results: DependencyReport[] = [];
	for ( const [
		dependency,
		{ requires, unknownReason },
	] of getDependencyRequirements( imports ) ) {
		const result: DependencyReport = {
			name: dependency,
			declaredRange: direct[ dependency ],
			existingPeerRange: peers[ dependency ],
			requires,
			checked: [],
			status: 'unverified',
		};
		results.push( result );
		if ( unknownReason ) {
			result.reason = unknownReason;
			continue;
		}
		try {
			result.checked = await releases.checkAll(
				dependency,
				result.requires
			);
			summarizeReleases( result );
		} catch ( error ) {
			result.reason =
				error instanceof Error ? error.message : String( error );
		}
	}
	return {
		name,
		version,
		dependencies: results,
		...( skippedPaths.length > 0 && { skippedPaths } ),
		...( staleAllowlist.length > 0 && { staleAllowlist } ),
	};
}

export function getDependencyRequirements( imports: PackageImports ) {
	const dependencies = new Map<
		string,
		{ requires: ConsumerRequirements[]; unknownReason?: string }
	>();
	for ( const [ request, requirement ] of imports ) {
		const name = dependencyName( request );
		if ( ! name ) {
			continue;
		}
		const dependency = dependencies.get( name ) ?? {
			requires: [],
			unknownReason: undefined,
		};
		const required: ConsumerRequirements = {
			request,
			requiredPublicExports: [],
		};
		for ( const [ kind, names ] of requirement.members ) {
			required[ releaseRules[ kind ].field ] = [ ...names ].sort();
		}
		dependency.requires.push( required );
		dependency.unknownReason ??= requirement.unknownReason;
		if ( ! requirement.members.size ) {
			dependency.unknownReason ??= `Could not determine which exports the bundle needs from ${ request }.`;
		}
		dependencies.set( name, dependency );
	}
	return [ ...dependencies ].sort( ( [ first ], [ second ] ) =>
		first.localeCompare( second )
	);
}

async function findStaleAllowlistEntries(
	releases: ReleaseChecks,
	name: string,
	paths: ReadonlyMap< string, string >,
	imports: PackageImports,
	skippedPaths: SkippedPath[],
	scan: ReturnType< typeof createConsumerRequirementsScanner >[ 'scan' ]
): Promise< AllowlistIssue[] > {
	const issues: AllowlistIssue[] = [];
	const matched = new Set(
		skippedPaths.map( ( entry ) => entry.relativePath )
	);
	for ( const [ relativePath, reason ] of paths ) {
		const entry = { package: name, relativePath, reason };
		if ( ! matched.has( relativePath ) ) {
			issues.push( { ...entry, status: 'unmatched' } );
			continue;
		}
		const remaining = new Map( paths );
		remaining.delete( relativePath );
		let restored: PackageImports;
		try {
			restored = scan( remaining ).requirements;
		} catch {
			// An unresolved module request in the restored code can block the import scan.
			continue;
		}
		const changed = new Map(
			[ ...restored ].filter( ( [ request, requirement ] ) => {
				const before = imports.get( request );
				return (
					! before ||
					!! before.unknownReason !== !! requirement.unknownReason ||
					! isDeepStrictEqual( before.members, requirement.members )
				);
			} )
		);
		if ( await canCheckLatestProviders( releases, changed ) ) {
			issues.push( { ...entry, status: 'unnecessary' } );
		}
	}
	return issues;
}

async function canCheckLatestProviders(
	releases: ReleaseChecks,
	imports: PackageImports
) {
	const dependencies = getDependencyRequirements( imports );
	if ( dependencies.some( ( [ , { unknownReason } ] ) => unknownReason ) ) {
		return false;
	}
	for ( const [ name, { requires } ] of dependencies ) {
		const result = await releases.checkLatest( name, requires );
		if ( ! result || result.status === 'unverified' ) {
			return false;
		}
	}
	return true;
}
