import { join } from 'node:path';
import semver from 'semver';
import { Node, Project } from 'ts-morph';
import { dependencyName } from './analysis/module-resolution.ts';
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

const extractor = '@wordpress/dependency-extraction-webpack-plugin';

function readBundledPackageNames( directory: string, version: string ) {
	const source = new Project( {
		skipFileDependencyResolution: true,
	} ).addSourceFileAtPath( join( directory, 'lib', 'util.js' ) );
	const list = source
		.getVariableDeclaration( 'BUNDLED_PACKAGES' )
		?.getInitializer();
	if (
		! Node.isArrayLiteralExpression( list ) ||
		! list.getElements().length
	) {
		throw new Error(
			`Could not read the bundled package list from ${ extractor }@${ version }.`
		);
	}

	const names = new Set< string >();
	for ( const element of list.getElements() ) {
		const name =
			Node.isStringLiteral( element ) &&
			dependencyName( element.getLiteralValue() );
		if ( ! name || ! /^@wordpress\/[a-z0-9._-]+$/.test( name ) ) {
			throw new Error(
				`Unsupported bundled package entry in ${ extractor }@${ version }.`
			);
		}
		names.add( name );
	}
	return [ ...names ].sort();
}

async function latestStable(
	store: ArtifactStore,
	name: string
): Promise< string > {
	const { versions } = await store.registry( name );
	const version = semver.valid(
		semver.maxSatisfying( Object.keys( versions ), '*' ) ?? ''
	);
	if ( ! version ) {
		throw new Error( `No stable npm release found for ${ name }.` );
	}
	return version;
}

export async function checkBundledPeerRanges(
	store: ArtifactStore,
	selected: string[],
	onReport: ( report: BundledPackageReport ) => void
): Promise< BundledReport > {
	const version = await latestStable( store, extractor );
	const { directory } = await store.package( extractor, version );
	const names = readBundledPackageNames( directory, version );

	const packages: BundledPackageReport[] = [];
	const exportCache: ExportCache = new Map();
	for ( const name of names ) {
		let packageVersion: string | undefined;
		let report: BundledPackageReport;
		try {
			packageVersion = await latestStable( store, name );
			report = await checkPeerRanges(
				store,
				{ name, version: packageVersion },
				selected,
				{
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
		extractor: { name: extractor, version },
		packages,
		unmatchedDependencies,
	};
}
