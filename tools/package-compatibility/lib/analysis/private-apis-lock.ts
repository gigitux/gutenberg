import { Node } from 'ts-morph';
import type { Project, CallExpression } from 'ts-morph';
import { resolveLocalImport } from './module-resolution.ts';
import {
	isPrivateOperationCall,
	readPropertyName,
	unwrap,
} from './private-apis.ts';

/**
 * Reads the keys registered by the provider for this browser entrypoint.
 *
 * @param project Shared analysis project for this provider release.
 * @param root    Root directory of the extracted package.
 * @param entry   Resolved JavaScript entrypoint to search.
 */
export function readRegisteredPrivateMemberNames(
	project: Project,
	root: string,
	entry: string
): Set< string > {
	const registration = findRegistration( project, root, entry );
	const argument = unwrap( registration.getArguments()[ 1 ] );
	const declaration = Node.isIdentifier( argument )
		? argument.getSymbol()?.getValueDeclaration()
		: undefined;
	const data = Node.isVariableDeclaration( declaration )
		? unwrap( declaration.getInitializer() )
		: argument;
	if ( ! Node.isObjectLiteralExpression( data ) ) {
		throw new Error(
			'Could not resolve the second argument of lock() to an object literal.'
		);
	}
	const names = new Set< string >();
	for ( const member of data.getProperties() ) {
		const name = readPropertyName(
			Node.isSpreadAssignment( member ) ? undefined : member.getNameNode()
		);
		if ( name === undefined ) {
			throw new Error( 'Found a nonliteral private API name.' );
		}
		names.add( name );
	}
	return names;
}

function findRegistration( project: Project, root: string, entry: string ) {
	const files = new Set( [ entry ] );
	for ( const file of files ) {
		const source = project.addSourceFileAtPath( file );
		for ( const declaration of [
			...source.getImportDeclarations(),
			...source.getExportDeclarations(),
		] ) {
			const request = declaration.getModuleSpecifierValue();
			if ( request?.startsWith( '.' ) && ! declaration.isTypeOnly() ) {
				const target = resolveLocalImport( root, file, request );
				if ( target ) {
					files.add( target );
				}
			}
		}
	}

	// Another entrypoint in the same project can have its own registration.
	const registrations: CallExpression[] = [];
	for ( const file of files ) {
		project.getSourceFileOrThrow( file ).forEachDescendant( ( node ) => {
			if ( isPrivateOperationCall( node, 'lock' ) ) {
				registrations.push( node );
			}
		} );
	}
	const [ registration, otherRegistration ] = registrations;
	if ( ! registration ) {
		throw new Error( 'Could not find a private API lock() call.' );
	}
	if ( otherRegistration ) {
		throw new Error( 'Found multiple private API lock() calls.' );
	}
	return registration;
}
