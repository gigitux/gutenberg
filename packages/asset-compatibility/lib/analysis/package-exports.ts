import { initSync, parse as parseCommonJs } from 'cjs-module-lexer';
import { Node, ts } from 'ts-morph';
import type { Manifest } from '../npm-artifacts.ts';
import {
	createExportBindingResolver,
	createJavaScriptProject,
} from './javascript-project.ts';
import {
	resolveJavaScriptFile,
	resolvePackageEntry,
} from './module-resolution.ts';
import { readLockedMembers } from './private-apis.ts';

export function readPackageExports(
	root: string,
	manifest: Manifest,
	subpath: string
): Set< string > | undefined {
	const entry = resolvePackageEntry( root, manifest, subpath );
	if ( ! entry ) {
		return undefined;
	}
	const project = createJavaScriptProject();
	const active = new Set< string >();

	function exportsFrom( file: string ): Set< string > {
		if ( active.has( file ) ) {
			return new Set();
		}
		active.add( file );
		try {
			const source = project.addSourceFileAtPath( file );
			if ( ts.isExternalModule( source.compilerNode ) ) {
				const names = new Set(
					source
						.getExportSymbols()
						.map( ( symbol ) => symbol.getName() )
				);
				for ( const declaration of source.getExportDeclarations() ) {
					const request = declaration.getModuleSpecifierValue();
					if ( declaration.compilerNode.exportClause || ! request ) {
						continue;
					}
					const reexport =
						request.startsWith( '.' ) &&
						resolveJavaScriptFile( root, file, request );
					if ( ! reexport ) {
						throw new Error(
							`Could not resolve wildcard re-export ${ request }.`
						);
					}
					for ( const name of exportsFrom( reexport ) ) {
						if ( name !== 'default' ) {
							names.add( name );
						}
					}
				}
				return names;
			}

			initSync();
			const parsed = parseCommonJs( source.getFullText() );
			const names = new Set( parsed.exports );
			const branches = parsed.reexports.map( ( request ) => {
				const reexport =
					request.startsWith( '.' ) &&
					resolveJavaScriptFile( root, file, request );
				if ( ! reexport ) {
					throw new Error(
						`Could not resolve CommonJS re-export ${ request }.`
					);
				}
				return exportsFrom( reexport );
			} );
			for ( const name of branches[ 0 ] ?? [] ) {
				if ( branches.every( ( branch ) => branch.has( name ) ) ) {
					names.add( name );
				}
			}
			if ( ! names.size ) {
				throw new Error(
					'The entrypoint has no statically recognizable exports.'
				);
			}
			names.add( 'default' );
			return names;
		} finally {
			active.delete( file );
		}
	}
	return exportsFrom( entry );
}

export function readPackagePrivateMembers(
	root: string,
	manifest: Manifest,
	subpath: string
): Set< string > {
	const entry = resolvePackageEntry( root, manifest, subpath );
	if ( ! entry ) {
		throw new Error( 'Could not resolve the JavaScript entrypoint.' );
	}
	const project = createJavaScriptProject();
	const { findExportedBinding, resolveExport } = createExportBindingResolver(
		root,
		project
	);
	const binding = findExportedBinding(
		project.addSourceFileAtPath( entry ),
		'privateApis'
	);
	const target = Node.isVariableDeclaration( binding )
		? binding.getNameNode()
		: undefined;
	if ( ! Node.isIdentifier( target ) ) {
		throw new Error( 'Could not resolve the exported privateApis object.' );
	}
	return new Set( readLockedMembers( target, resolveExport ) );
}
