import { relative } from 'node:path';
import { Node, SyntaxKind } from 'ts-morph';
import type {
	Identifier,
	PropertyAccessExpression,
	SourceFile,
} from 'ts-morph';
import type { Manifest } from '../npm-artifacts.ts';
import { createJavaScriptProject, getNamespace } from './javascript-project.ts';
import {
	dependencyName,
	resolveJavaScriptFile,
	resolvePackageEntry,
} from './module-resolution.ts';

type Requirement = {
	names: Set< string >;
	unknown: boolean;
};

export function readPackageImports(
	root: string,
	manifest: Manifest,
	dependencies: ReadonlySet< string >,
	bundledRequests: ReadonlySet< string >
): Map< string, Requirement > {
	const entry = resolvePackageEntry( root, manifest, '.' );
	if ( ! entry ) {
		throw new Error(
			'The bundled package has no resolvable browser JavaScript entry.'
		);
	}
	const project = createJavaScriptProject();
	const visited = new Set< string >();
	const requirements: Map< string, Requirement > = new Map();

	function visit( file: string ) {
		if ( visited.has( file ) ) {
			return;
		}
		visited.add( file );
		const source = project.addSourceFileAtPath( file );

		function visitRequest( request: string ): Requirement | undefined {
			if ( request.startsWith( '.' ) ) {
				if ( ! /\.(?:css|scss|json|svg|wasm)$/.test( request ) ) {
					const target = resolveJavaScriptFile( root, file, request );
					if ( ! target ) {
						throw new Error(
							`Could not resolve ${ request } in ${ relative( root, file ) }.`
						);
					}
					visit( target );
				}
				return undefined;
			}
			const name = dependencyName( request );
			if (
				! name ||
				! dependencies.has( name ) ||
				bundledRequests.has( request )
			) {
				return undefined;
			}
			const result = requirements.get( request ) ?? {
				names: new Set(),
				unknown: false,
			};
			requirements.set( request, result );
			return result;
		}
		readModuleImports( source, root, visitRequest );
	}

	visit( entry );
	return requirements;
}

function readModuleImports(
	source: SourceFile,
	root: string,
	visitRequest: ( request: string ) => Requirement | undefined
) {
	const requests: Map< string, Requirement > = new Map();
	for ( const declaration of [
		...source.getImportDeclarations(),
		...source.getExportDeclarations(),
	] ) {
		const request = declaration.getModuleSpecifierValue();
		if ( ! request || declaration.isTypeOnly() ) {
			continue;
		}
		const result = visitRequest( request );
		if ( ! result ) {
			continue;
		}
		requests.set( request, result );
		const isImport = Node.isImportDeclaration( declaration );
		const specifiers = isImport
			? declaration.getNamedImports()
			: declaration.getNamedExports();
		if ( ! isImport && ! specifiers.length ) {
			result.unknown = true;
		}
		if (
			( isImport && declaration.getDefaultImport() ) ||
			specifiers.some( ( item ) => item.getName() === 'default' )
		) {
			result.names.add( 'default' );
		}
		for ( const specifier of specifiers ) {
			const name = specifier.getName();
			if ( ! specifier.isTypeOnly() && name !== 'default' ) {
				result.names.add( name );
			}
		}
	}
	for ( const access of source.getDescendantsOfKind(
		SyntaxKind.PropertyAccessExpression
	) ) {
		const namespace = getNamespace( access.getExpression() );
		const result = namespaceRequirement( namespace );
		if ( namespace && result && ! isGuardedRead( access, namespace ) ) {
			const name = access.getName();
			result.names.add( name );
		}
	}
	for ( const access of source.getDescendantsOfKind(
		SyntaxKind.ElementAccessExpression
	) ) {
		const result = namespaceRequirement(
			getNamespace( access.getExpression() )
		);
		if ( result ) {
			const argument = access.getArgumentExpression();
			if ( Node.isStringLiteral( argument ) ) {
				const name = argument.getLiteralValue();
				result.names.add( name );
			} else {
				result.unknown = true;
			}
		}
	}
	for ( const call of source.getDescendantsOfKind(
		SyntaxKind.CallExpression
	) ) {
		const callee = call.getExpression();
		if (
			callee.getKind() !== SyntaxKind.ImportKeyword &&
			( ! Node.isIdentifier( callee ) || callee.getText() !== 'require' )
		) {
			continue;
		}
		const [ argument ] = call.getArguments();
		if ( ! Node.isStringLiteral( argument ) ) {
			throw new Error(
				`Found a computed module request in ${ relative( root, source.getFilePath() ) }.`
			);
		}
		const request = argument.getLiteralValue();
		if (
			request.startsWith( '.' ) &&
			Node.isIdentifier( callee ) &&
			callee
				.getSymbol()
				?.getDeclarations()
				.some( Node.isParameterDeclaration )
		) {
			// A vendored module can resolve relative requests through its own loader.
			continue;
		}
		const result = visitRequest( request );
		if ( result ) {
			result.unknown = true;
		}
	}

	function namespaceRequirement( namespace: Identifier | undefined ) {
		const declaration = namespace?.getFirstAncestorByKind(
			SyntaxKind.ImportDeclaration
		);
		return (
			declaration && requests.get( declaration.getModuleSpecifierValue() )
		);
	}
}

function isGuardedRead(
	access: PropertyAccessExpression,
	namespace: Identifier
): boolean {
	for ( const parent of access.getAncestors() ) {
		if ( ! Node.isIfStatement( parent ) ) {
			continue;
		}
		const condition = parent.getExpression();
		if (
			Node.isPropertyAccessExpression( condition ) &&
			getNamespace( condition.getExpression() ) === namespace &&
			condition.getName() === access.getName() &&
			( condition === access ||
				access.getAncestors().includes( parent.getThenStatement() ) )
		) {
			return true;
		}
	}
	return false;
}
