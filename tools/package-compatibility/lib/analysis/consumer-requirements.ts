import { relative, sep } from 'node:path';
import type { SkippedPath } from '../report.ts';
import { readSourcePath } from '../allowlist.ts';
import type { ApiUse, ImportRequirement } from '../compatibility.ts';
import type { Manifest } from '../npm-artifacts.ts';
import { createJavaScriptProject } from './javascript-project.ts';
import {
	resolveLocalImport,
	resolvePackageEntry,
} from './module-resolution.ts';
import { dependencyName } from '../package-name.ts';
import { readModuleRequests } from './module-requests.ts';
import type { ReadBindings } from './module-requests.ts';

type ModuleEdge = { file: string } | { request: string; uses: ApiUse[] };

function recordUses(
	requirements: Map< string, ImportRequirement >,
	request: string,
	uses: ApiUse[],
	filename: string
) {
	const required: ImportRequirement = requirements.get( request ) ?? {
		members: new Map(),
	};
	for ( const use of uses ) {
		if ( use.kind === 'unknown' ) {
			required.unknownReason ??= `${ filename }: ${ use.reason }`;
			continue;
		}
		const names = required.members.get( use.kind ) ?? new Set< string >();
		names.add( use.name );
		required.members.set( use.kind, names );
	}
	requirements.set( request, required );
}

export function createConsumerRequirementsScanner(
	root: string,
	manifest: Manifest,
	dependencies: ReadonlySet< string >,
	bundledRequests: ReadonlySet< string >,
	readBindings: ReadBindings,
	entrypoints = [ manifest.name ]
) {
	const entries = entrypoints.map( ( request ) => {
		const entry = resolvePackageEntry( root, manifest, request );
		if ( ! entry ) {
			throw new Error(
				`Could not resolve the browser JavaScript entry ${ request }.`
			);
		}
		return entry;
	} );
	const project = createJavaScriptProject();
	const modules = new Map< string, ModuleEdge[] >();
	const sources = new Map< string, string | undefined >();

	function isExternal( request: string ) {
		const name = dependencyName( request );
		return (
			!! name &&
			dependencies.has( name ) &&
			! bundledRequests.has( request )
		);
	}

	function edgesOf( file: string, filename: string ) {
		const cached = modules.get( file );
		if ( cached ) {
			return cached;
		}
		const edges: ModuleEdge[] = [];
		const source = project.addSourceFileAtPath( file );
		for ( const item of readModuleRequests(
			source,
			filename,
			isExternal,
			readBindings
		) ) {
			if ( item.request.startsWith( '.' ) ) {
				const target = resolveLocalImport( root, file, item.request );
				if ( target ) {
					edges.push( { file: target } );
				}
			} else if ( isExternal( item.request ) ) {
				edges.push( item );
			}
		}
		modules.set( file, edges );
		return edges;
	}

	const scan = ( paths?: ReadonlyMap< string, string > ) => {
		const requirements = new Map< string, ImportRequirement >();
		const skippedPaths: SkippedPath[] = [];
		const visited = new Set< string >();
		function visit( file: string ) {
			if ( visited.has( file ) ) {
				return;
			}
			visited.add( file );
			const filename = relative( root, file ).split( sep ).join( '/' );
			if ( paths?.size ) {
				if ( ! sources.has( file ) ) {
					sources.set( file, readSourcePath( root, file ) );
				}
				const relativePath = sources.get( file );
				const reason = relativePath && paths.get( relativePath );
				if ( relativePath && reason ) {
					skippedPaths.push( {
						package: manifest.name,
						relativePath,
						reason,
						file: filename,
					} );
					return;
				}
			}
			for ( const edge of edgesOf( file, filename ) ) {
				if ( 'file' in edge ) {
					visit( edge.file );
				} else {
					recordUses(
						requirements,
						edge.request,
						edge.uses,
						filename
					);
				}
			}
		}
		for ( const entry of entries ) {
			visit( entry );
		}
		return { requirements, skippedPaths };
	};

	return { scan };
}
