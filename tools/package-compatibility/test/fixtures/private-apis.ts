// Each evaluated module gets its own lock registry, just as each bundled copy does.
export const privateApiSource = `
	const registry = new WeakMap();
	export function __dangerousOptInToUnstableAPIsOnlyForCoreModules( consent, name ) {
		if ( consent !== 'current consent' ) {
			throw new Error( 'Private API consent does not match' );
		}
		if ( ! allowed.has( name ) ) {
			throw new Error( 'Private API module is not allowlisted' );
		}
		return {
			lock: ( key, value ) => registry.set( key, value ),
			unlock: ( key ) => {
				if ( ! key ) {
					throw new Error( 'Cannot unlock an undefined object' );
				}
				if ( ! registry.has( key ) ) {
					throw new Error( 'Cannot unlock an object that was not locked before' );
				}
				return registry.get( key );
			},
		};
	}
`;

export function privateApiOperations(
	moduleName: string,
	consent = 'current consent'
) {
	return `
		import { __dangerousOptInToUnstableAPIsOnlyForCoreModules as optIn } from '@wordpress/private-apis';
		const { lock, unlock } = optIn( ${ JSON.stringify( consent ) }, ${ JSON.stringify( moduleName ) } );
	`;
}
