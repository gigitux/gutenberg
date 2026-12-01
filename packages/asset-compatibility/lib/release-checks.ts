import semver from 'semver';
import {
	readPackageExports,
	readPackagePrivateMembers,
} from './analysis/package-exports.ts';
import type { ArtifactStore } from './npm-artifacts.ts';

export type RequiredExports = {
	request: string;
	names: string[];
	privateMembers?: string[];
};

export type ReleaseCheck = {
	version: string;
	status: 'pass' | 'fail' | 'unverified';
	reason?: string;
};

type PackageExports = {
	names: Set< string > | undefined;
	privateMembers?: Set< string >;
};
export type ExportCache = Map< string, PackageExports >;

export async function checkDependencyReleases(
	store: ArtifactStore,
	dependency: string,
	requires: RequiredExports[],
	exportCache?: ExportCache
): Promise< ReleaseCheck[] > {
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
				checkVersion(
					store,
					dependency,
					version,
					requires,
					exportCache
				)
			)
		);
		checked.push( ...checks );
	}
	return checked;
}

async function checkVersion(
	store: ArtifactStore,
	dependency: string,
	version: string,
	requires: RequiredExports[],
	exportCache?: ExportCache
): Promise< ReleaseCheck > {
	try {
		let artifact;
		for ( const { request, names, privateMembers } of requires ) {
			const key = `${ request }@${ version }`;
			const subpath = '.' + request.slice( dependency.length );
			let available = exportCache?.get( key );
			if ( ! available ) {
				artifact ??= await store.package( dependency, version );
				available = {
					names: readPackageExports(
						artifact.directory,
						artifact.manifest,
						subpath
					),
				};
				exportCache?.set( key, available );
			}
			const exported = available.names;
			if ( ! exported ) {
				return {
					version,
					status: 'fail',
					reason: `Missing JavaScript entrypoint ${ request }.`,
				};
			}
			const missing = names.filter( ( name ) => ! exported.has( name ) );
			if ( missing.length ) {
				return {
					version,
					status: 'fail',
					reason: `${ request } is missing ${ missing.join( ', ' ) }.`,
				};
			}
			if ( privateMembers ) {
				if ( ! available.privateMembers ) {
					artifact ??= await store.package( dependency, version );
					available.privateMembers = readPackagePrivateMembers(
						artifact.directory,
						artifact.manifest,
						subpath
					);
				}
				const locked = available.privateMembers;
				const missingMembers = privateMembers.filter(
					( name ) => ! locked.has( name )
				);
				if ( missingMembers.length ) {
					return {
						version,
						status: 'fail',
						reason: `${ request } does not lock ${ missingMembers.join( ', ' ) } in privateApis.`,
					};
				}
			}
		}
		return { version, status: 'pass' };
	} catch ( error ) {
		return {
			version,
			status: 'unverified',
			reason: error instanceof Error ? error.message : String( error ),
		};
	}
}
