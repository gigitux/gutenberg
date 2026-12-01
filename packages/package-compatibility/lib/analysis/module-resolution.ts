import { statSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import type { Manifest } from '../npm-artifacts.ts';

function browserImport( entry: unknown ): string | undefined {
	if ( typeof entry === 'string' ) {
		return entry;
	}
	if ( entry && typeof entry === 'object' ) {
		for ( const [ condition, value ] of Object.entries( entry ) ) {
			if (
				[
					'import',
					'module',
					'browser',
					'production',
					'webpack',
					'default',
				].includes( condition )
			) {
				const target = browserImport( value );
				if ( target ) {
					return target;
				}
			}
		}
	}
	return undefined;
}

export function resolveJavaScriptFile(
	root: string,
	from: string,
	name: string
): string | undefined {
	const path = resolve( dirname( from ), name );
	const location = relative( root, path );
	if ( /^(?:\.\.(?:[/\\]|$))/.test( location ) ) {
		throw new Error( `The import ${ name } points outside the package.` );
	}
	return [
		path,
		path + '.js',
		path + '.mjs',
		resolve( path, 'index.js' ),
		resolve( path, 'index.mjs' ),
	].find(
		( file ) =>
			/\.[cm]?jsx?$/.test( file ) &&
			statSync( file, { throwIfNoEntry: false } )?.isFile()
	);
}

export function resolvePackageEntry(
	root: string,
	manifest: Manifest
): string | undefined {
	const exports = manifest.exports;
	const target =
		exports === undefined
			? ( ( typeof manifest.browser === 'string'
					? manifest.browser
					: undefined ) ??
				manifest.module ??
				manifest.main ??
				'./index.js' )
			: browserImport(
					exports &&
						typeof exports === 'object' &&
						Object.hasOwn( exports, '.' )
						? ( exports as Record< string, unknown > )[ '.' ]
						: exports
				);
	return target
		? resolveJavaScriptFile( root, resolve( root, 'package.json' ), target )
		: undefined;
}

export function dependencyName( specifier: string ): string | undefined {
	return /^((?:@[^/]+\/)?[^/]+)/.exec( specifier )?.[ 1 ];
}

export function isWordPressPackageName( name: string ): boolean {
	return /^@wordpress\/[a-z0-9._-]+$/.test( name );
}
