import { Node, Project, VariableDeclarationKind } from 'ts-morph';
import type { Identifier } from 'ts-morph';

export function createJavaScriptProject() {
	return new Project( {
		compilerOptions: { allowJs: true, noLib: true, noResolve: true },
		skipFileDependencyResolution: true,
	} );
}

// Resolve a namespace identifier or a chain of simple const aliases to its import.
export function getNamespace( node: Node ): Identifier | undefined {
	while ( Node.isIdentifier( node ) ) {
		const [ declaration ] = node.getSymbol()?.getDeclarations() ?? [];
		if ( Node.isNamespaceImport( declaration ) ) {
			return declaration.getNameNode();
		}
		if (
			! Node.isVariableDeclaration( declaration ) ||
			declaration.getVariableStatement()?.getDeclarationKind() !==
				VariableDeclarationKind.Const
		) {
			break;
		}
		const initializer = declaration.getInitializer();
		// A const alias can only refer to a binding that has already initialized.
		if ( ! initializer || declaration.getStart() > node.getStart() ) {
			break;
		}
		node = initializer;
	}
	return undefined;
}
