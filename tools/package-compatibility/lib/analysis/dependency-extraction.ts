import { Node, Project } from 'ts-morph';

const name = '@wordpress/dependency-extraction-webpack-plugin';

export function readBundledRequests( filename: string ) {
	const source = new Project( {
		skipFileDependencyResolution: true,
	} ).addSourceFileAtPath( filename );
	const list = source
		.getVariableDeclaration( 'BUNDLED_PACKAGES' )
		?.getInitializer();
	if (
		! Node.isArrayLiteralExpression( list ) ||
		! list.getElements().length
	) {
		throw new Error(
			`Could not read the bundled package list from ${ name } in the checkout.`
		);
	}

	const bundledRequests = new Set< string >();
	for ( const element of list.getElements() ) {
		const request = Node.isStringLiteral( element )
			? element.getLiteralValue()
			: '';
		if ( ! request ) {
			throw new Error(
				`Unsupported bundled package entry in ${ name } in the checkout.`
			);
		}
		bundledRequests.add( request );
	}

	return bundledRequests;
}
