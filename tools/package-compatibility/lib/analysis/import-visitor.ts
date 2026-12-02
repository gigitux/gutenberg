import { Node, SyntaxKind, VariableDeclarationKind } from 'ts-morph';
import type {
	Identifier,
	ImportDeclaration,
	ExportDeclaration,
} from 'ts-morph';
import type { ApiUse } from '../compatibility.ts';
import { readRequiredPrivateMemberNames } from './private-apis-unlock.ts';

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
		if ( name === 'privateApis' ) {
			const binding =
				Node.isImportSpecifier( specifier ) &&
				( specifier.getAliasNode() ?? specifier.getNameNode() );
			uses.push(
				...privateUses(
					binding && Node.isIdentifier( binding )
						? references( binding )
						: []
				)
			);
		} else {
			uses.push( { kind: 'public-export', name } );
		}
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

function privateUses( nodes: Node[] ): ApiUse[] {
	const members = readRequiredPrivateMemberNames( nodes );
	return members
		? Array.from( members, ( name ) => ( {
				kind: 'private-member',
				name,
			} ) )
		: [
				{
					kind: 'unknown',
					reason: 'The members read from privateApis could not be determined.',
				},
			];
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
	const privateReads: Node[] = [];
	for ( const [ read, name ] of reads ) {
		if ( name === 'privateApis' ) {
			privateReads.push( read );
		} else if ( ! isGuardedRead( read, name, reads ) ) {
			uses.push( { kind: 'public-export', name } );
		}
	}
	if ( privateReads.some( isConditionalRead ) ) {
		uses.push( {
			kind: 'unknown',
			reason: 'A conditional private API read could not be determined.',
		} );
	} else if ( privateReads.length ) {
		uses.push( ...privateUses( privateReads ) );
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

function isConditionalRead( read: Node ): boolean {
	return read.getAncestors().some( ( ancestor ) => {
		if (
			Node.isIfStatement( ancestor ) ||
			Node.isConditionalExpression( ancestor ) ||
			Node.isCaseClause( ancestor ) ||
			Node.isDefaultClause( ancestor )
		) {
			return true;
		}
		if ( ! Node.isBinaryExpression( ancestor ) ) {
			return false;
		}
		const operator = ancestor.getOperatorToken().getKind();
		return (
			operator === SyntaxKind.AmpersandAmpersandToken ||
			operator === SyntaxKind.BarBarToken ||
			operator === SyntaxKind.QuestionQuestionToken
		);
	} );
}
