import type { DependencyReport } from './report.ts';

export function summarizeReleases( result: DependencyReport ) {
	const first = result.checked.findIndex(
		( check ) => check.status === 'pass'
	);
	if ( first === -1 ) {
		if (
			result.checked.length &&
			result.checked.every( ( check ) => check.status === 'fail' )
		) {
			result.status = 'incompatible';
			result.reason =
				'None of the stable releases provide all required APIs.';
		} else {
			result.reason =
				'Could not verify a stable release that provides all required APIs.';
		}
		return;
	}
	const ranges = [];
	for ( let index = first; index < result.checked.length; index++ ) {
		if ( result.checked[ index ].status !== 'pass' ) {
			continue;
		}
		const lower = result.checked[ index ].version;
		while ( result.checked[ index + 1 ]?.status === 'pass' ) {
			index++;
		}
		const upper = result.checked[ index ].version;
		ranges.push( lower === upper ? lower : `>=${ lower } <=${ upper }` );
	}
	result.minimumVerified = result.checked[ first ].version;
	result.suggestedPeerRange = ranges.join( ' || ' );
	if (
		result.checked
			.slice( 0, first )
			.some( ( check ) => check.status === 'unverified' )
	) {
		result.reason =
			'An older release could not be checked. This is the oldest verified version.';
	} else {
		result.status = 'verified';
	}
}
