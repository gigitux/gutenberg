import { Node, VariableDeclarationKind } from 'ts-morph';
import type {
	Identifier,
	ImportDeclaration,
	ExportDeclaration,
} from 'ts-morph';
import type { ApiUse } from '../compatibility.ts';

export function readBindings(
	statement: ImportDeclaration | ExportDeclaration
): ApiUse[] {
	const uses: ApiUse[] = [];
	const isImport = Node.isImportDeclaration( statement );
	const namespace = isImport && statement.getNamespaceImport();
	if ( namespace ) {
		uses.push( ...readNamespace( namespace ) );
	}
	if ( isImport && statement.getDefaultImport() ) {
		uses.push( { kind: 'public-export', name: 'default' } );
	}
	const specifiers = isImport
		? statement.getNamedImports()
		: statement.getNamedExports();
	if ( ! isImport && ! specifiers.length ) {
		uses.push( {
			kind: 'unknown',
			reason: 'A wildcard re-export does not identify the required names.',
		} );
	}
	for ( const specifier of specifiers ) {
		if ( specifier.isTypeOnly() ) {
			continue;
		}
		const name = specifier.getName();
		uses.push( publicUse( name ) );
	}
	return uses;
}

function references( binding: Identifier ) {
	return binding
		.findReferencesAsNodes()
		.filter(
			( use ) =>
				use !== binding &&
				use.getSourceFile() === binding.getSourceFile()
		);
}

function publicUse( name: string ): ApiUse {
	return name === 'privateApis'
		? {
				kind: 'unknown',
				reason: 'The members read from privateApis could not be determined.',
			}
		: { kind: 'public-export', name };
}

function readNamespace( namespace: Identifier ): ApiUse[] {
	const uses: ApiUse[] = [];
	const bindings = new Set( [ namespace ] );
	const reads = new Map< Node, string >();
	for ( const binding of bindings ) {
		for ( const reference of references( binding ) ) {
			const parent = reference.getParent();
			if (
				Node.isPropertyAccessExpression( parent ) &&
				parent.getExpression() === reference
			) {
				reads.set( parent, parent.getName() );
				continue;
			}
			if (
				Node.isElementAccessExpression( parent ) &&
				parent.getExpression() === reference
			) {
				const key = parent.getArgumentExpression();
				if ( Node.isStringLiteral( key ) ) {
					reads.set( parent, key.getLiteralValue() );
					continue;
				}
			}
			if (
				Node.isVariableDeclaration( parent ) &&
				parent.getInitializer() === reference
			) {
				const alias = parent.getNameNode();
				const statement = parent.getVariableStatement();
				if (
					Node.isIdentifier( alias ) &&
					statement?.getDeclarationKind() ===
						VariableDeclarationKind.Const &&
					! statement.isExported()
				) {
					bindings.add( alias );
					continue;
				}
			}
			uses.push( {
				kind: 'unknown',
				reason: 'A namespace escapes or is accessed with a computed key.',
			} );
		}
	}
	for ( const [ read, name ] of reads ) {
		if ( ! isGuardedRead( read, name, reads ) ) {
			uses.push( publicUse( name ) );
		}
	}
	return uses;
}

function isGuardedRead(
	read: Node,
	name: string,
	reads: ReadonlyMap< Node, string >
) {
	const ancestors = read.getAncestors();
	return ancestors.some( ( parent ) => {
		if ( ! Node.isIfStatement( parent ) ) {
			return false;
		}
		const condition = parent.getExpression();
		return (
			reads.get( condition ) === name &&
			( condition === read ||
				ancestors.includes( parent.getThenStatement() ) )
		);
	} );
}
