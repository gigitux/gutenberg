export function dependencyName( specifier: string ): string | undefined {
	return /^((?:@[^/]+\/)?[^/]+)/.exec( specifier )?.[ 1 ];
}

export function isWordPressPackageName( name: string ): boolean {
	return /^@wordpress\/[a-z0-9._-]+$/.test( name );
}
