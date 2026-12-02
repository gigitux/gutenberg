import { Node } from 'ts-morph';
import type { CallExpression } from 'ts-morph';
import {
	isPrivateOperationCall,
	readLiteralKey,
	readPropertyName,
} from './private-apis.ts';

/**
 * Collects the keys required by every use of a consumer's privateApis binding.
 *
 * @param uses References to the consumer’s imported private API object.
 */
export function readRequiredPrivateMemberNames(
	uses: Node[]
): Set< string > | undefined {
	const members = new Set< string >();
	for ( const use of uses ) {
		const call = use.getParent();
		if (
			! isPrivateOperationCall( call, 'unlock' ) ||
			call.getArguments()[ 0 ] !== use
		) {
			return undefined;
		}
		const names = readUnlockResult( call );
		if ( ! names ) {
			return undefined;
		}
		for ( const name of names ) {
			members.add( name );
		}
	}
	return members.size ? members : undefined;
}

function readUnlockResult( call: CallExpression ): string[] | undefined {
	const read = call.getParent();
	if (
		Node.isPropertyAccessExpression( read ) &&
		read.getExpression() === call
	) {
		return [ read.getName() ];
	}
	if (
		Node.isElementAccessExpression( read ) &&
		read.getExpression() === call
	) {
		const name = readLiteralKey( read.getArgumentExpression() );
		return name === undefined ? undefined : [ name ];
	}
	const pattern =
		Node.isVariableDeclaration( read ) && read.getInitializer() === call
			? read.getNameNode()
			: undefined;
	if ( ! Node.isObjectBindingPattern( pattern ) ) {
		return undefined;
	}
	const names: string[] = [];
	for ( const binding of pattern.getElements() ) {
		const name = readPropertyName(
			binding.getPropertyNameNode() ?? binding.getNameNode()
		);
		if (
			name === undefined ||
			binding.getDotDotDotToken() ||
			binding.getInitializer()
		) {
			return undefined;
		}
		names.push( name );
	}
	return names;
}
