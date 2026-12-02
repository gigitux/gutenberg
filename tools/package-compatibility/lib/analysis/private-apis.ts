import { Node, VariableDeclarationKind } from 'ts-morph';
import type { CallExpression, Symbol } from 'ts-morph';

const privateApiOptInName = '__dangerousOptInToUnstableAPIsOnlyForCoreModules';

export function unwrap( node: Node | undefined ): Node | undefined {
	while ( Node.isParenthesizedExpression( node ) ) {
		node = node.getExpression();
	}
	return node;
}

// Follow imported bindings and immutable local aliases back to the opt-in.
function operationBinding( expression: Node ) {
	let node = unwrap( expression );
	const seen = new Set< Symbol >();
	while ( Node.isIdentifier( node ) ) {
		const symbol = node.getSymbol();
		const target = symbol?.isAlias() ? symbol.getAliasedSymbol() : symbol;
		if ( ! target || seen.has( target ) ) {
			return;
		}
		seen.add( target );
		const declaration = target.getValueDeclaration();
		if ( Node.isBindingElement( declaration ) ) {
			return declaration;
		}
		if (
			! Node.isVariableDeclaration( declaration ) ||
			declaration.getVariableStatement()?.getDeclarationKind() !==
				VariableDeclarationKind.Const
		) {
			return;
		}
		node = unwrap( declaration.getInitializer() );
	}
	return undefined;
}

/**
 * Recognizes a call through its WordPress opt-in binding, including imported aliases.
 *
 * @param node      Candidate call site.
 * @param operation WordPress opt-in operation to match.
 */
export function isPrivateOperationCall(
	node: Node | undefined,
	operation: 'lock' | 'unlock'
): node is CallExpression {
	if ( ! Node.isCallExpression( node ) ) {
		return false;
	}
	const binding = operationBinding( node.getExpression() );
	if ( ! binding ) {
		return false;
	}

	const pattern = binding.getParent();
	const declaration = pattern.getParent();
	if (
		! Node.isObjectBindingPattern( pattern ) ||
		! Node.isVariableDeclaration( declaration ) ||
		readPropertyName(
			binding.getPropertyNameNode() ?? binding.getNameNode()
		) !== operation
	) {
		return false;
	}
	const initializer = unwrap( declaration.getInitializer() );
	if ( ! Node.isCallExpression( initializer ) ) {
		return false;
	}

	const optIn = unwrap( initializer.getExpression() );
	const imported = Node.isIdentifier( optIn )
		? optIn.getSymbol()?.getDeclarations()[ 0 ]
		: undefined;
	return (
		Node.isImportSpecifier( imported ) &&
		imported.getName() === privateApiOptInName &&
		imported.getImportDeclaration().getModuleSpecifierValue() ===
			'@wordpress/private-apis'
	);
}

export function readPropertyName( node: Node | undefined ): string | undefined {
	if ( Node.isIdentifier( node ) ) {
		return node.getText();
	}
	return readLiteralKey(
		Node.isComputedPropertyName( node ) ? node.getExpression() : node
	);
}

// A bracketed identifier is an expression; only literal keys have a known name.
export function readLiteralKey(
	expression: Node | undefined
): string | undefined {
	const node = unwrap( expression );
	if ( Node.isStringLiteral( node ) || Node.isNumericLiteral( node ) ) {
		return String( node.getLiteralValue() );
	}
	return undefined;
}
