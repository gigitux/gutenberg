import { ts } from 'ts-morph';
import type { Project } from 'ts-morph';
import { resolveJavaScriptFile } from './module-resolution.ts';

export function readPublicExportNames(
	project: Project,
	root: string,
	entry: string
): Set< string > {
	const names = new Set< string >();
	const files = new Set( [ entry ] );

	for ( const file of files ) {
		const source = project.addSourceFileAtPath( file );
		// A .mjs file is an ES module even when it has no import or export syntax.
		if (
			! file.endsWith( '.mjs' ) &&
			! ts.isExternalModule( source.compilerNode )
		) {
			throw new Error(
				'The file has no statically recognizable ES module exports.'
			);
		}
		for ( const symbol of source.getExportSymbols() ) {
			const name = symbol.getName();
			if ( file === entry || name !== 'default' ) {
				names.add( name );
			}
		}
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
			// Queue the target and skip files already visited or queued.
			files.add( reexport );
		}
	}
	return names;
}
