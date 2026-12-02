import type { ConsumerRequirements, Verdict } from '../report.ts';
import type {
	ProviderLookup,
	ReleaseRule,
	RuleKind,
} from '../compatibility.ts';
import { publicExport } from './public-export.ts';
import { privateMember } from './private-member.ts';

export const releaseRules = {
	'public-export': publicExport,
	'private-member': privateMember,
} satisfies Record< RuleKind, ReleaseRule >;

export function evaluateRequirements(
	requires: ConsumerRequirements[],
	lookup: ProviderLookup
): Verdict {
	for ( const requirement of requires ) {
		const { request } = requirement;
		const entry = lookup( request );
		if ( ! entry ) {
			return {
				status: 'fail',
				reason: `Missing JavaScript entrypoint ${ request }.`,
			};
		}
		for ( const rule of Object.values( releaseRules ) ) {
			const requiredNames = requirement[ rule.field ];
			if ( requiredNames?.length ) {
				const verdict = rule.check( request, requiredNames, entry );
				if ( verdict.status !== 'pass' ) {
					return verdict;
				}
			}
		}
	}
	return { status: 'pass' };
}
