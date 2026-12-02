import { Node, SyntaxKind } from 'ts-morph';
import type {
	CallExpression,
	ExportDeclaration,
	ImportDeclaration,
	SourceFile,
} from 'ts-morph';
import type { ApiUse } from '../compatibility.ts';

export type ReadBindings = (
	statement: ImportDeclaration | ExportDeclaration
) => ApiUse[];
type ModuleRequest = { request: string; uses: ApiUse[] };

// Keep graph traversal outside the AST visitor. Each fact describes this file.
export function readModuleRequests(
	source: SourceFile,
	filename: string,
	isExternal: ( request: string ) => boolean,
	readBindings: ReadBindings
): ModuleRequest[] {
	const requests: ModuleRequest[] = [];

	source.forEachDescendant( ( node ) => {
		if (
			Node.isImportDeclaration( node ) ||
			Node.isExportDeclaration( node )
		) {
			const request = node.getModuleSpecifierValue();
			if ( request && ! node.isTypeOnly() ) {
				requests.push( {
					request,
					uses: isExternal( request ) ? readBindings( node ) : [],
				} );
			}
			return;
		}
		if ( ! Node.isCallExpression( node ) ) {
			return;
		}
		const request = readModuleCall( node, filename );
		if ( request === undefined ) {
			return;
		}
		requests.push( {
			request,
			uses: [
				{
					kind: 'unknown',
					reason: 'The exports used by a dynamic module request could not be determined.',
				},
			],
		} );
	} );
	return requests;
}

function readModuleCall( call: CallExpression, filename: string ) {
	const callee = call.getExpression();
	if (
		callee.getKind() !== SyntaxKind.ImportKeyword &&
		( ! Node.isIdentifier( callee ) || callee.getText() !== 'require' )
	) {
		return;
	}
	const binding = Node.isIdentifier( callee )
		? callee.getSymbol()?.getValueDeclaration()
		: undefined;
	if ( Node.isFunctionDeclaration( binding ) ) {
		return;
	}
	const [ argument ] = call.getArguments();
	if ( ! Node.isStringLiteral( argument ) ) {
		throw new Error( `Found a computed module request in ${ filename }.` );
	}
	const request = argument.getLiteralValue();
	// A vendored loader parameter can resolve relative paths inside its own bundle.
	if ( Node.isParameterDeclaration( binding ) && request.startsWith( '.' ) ) {
		return;
	}
	return request;
}
