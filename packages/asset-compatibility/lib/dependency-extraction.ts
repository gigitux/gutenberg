import { join } from 'node:path';
import { Node, Project } from 'ts-morph';
import {
	dependencyName,
	isWordPressPackageName,
} from './analysis/module-resolution.ts';
import { latestStableVersion } from './npm-artifacts.ts';
import type { ArtifactStore } from './npm-artifacts.ts';

const name = '@wordpress/dependency-extraction-webpack-plugin';

export async function readDependencyExtraction( store: ArtifactStore ) {
	const version = await latestStableVersion( store, name );
	const { directory } = await store.package( name, version );
	const source = new Project( {
		skipFileDependencyResolution: true,
	} ).addSourceFileAtPath( join( directory, 'lib', 'util.js' ) );
	const list = source
		.getVariableDeclaration( 'BUNDLED_PACKAGES' )
		?.getInitializer();
	if (
		! Node.isArrayLiteralExpression( list ) ||
		! list.getElements().length
	) {
		throw new Error(
			`Could not read the bundled package list from ${ name }@${ version }.`
		);
	}

	const bundledRequests = new Set< string >();
	const bundledPackages = new Set< string >();
	for ( const element of list.getElements() ) {
		const request = Node.isStringLiteral( element )
			? element.getLiteralValue()
			: '';
		const packageName = dependencyName( request );
		if ( ! packageName || ! isWordPressPackageName( packageName ) ) {
			throw new Error(
				`Unsupported bundled package entry in ${ name }@${ version }.`
			);
		}
		bundledRequests.add( request );
		bundledPackages.add( packageName );
	}

	return {
		extractor: { name, version },
		bundledRequests,
		bundledPackages: [ ...bundledPackages ].sort(),
	};
}
