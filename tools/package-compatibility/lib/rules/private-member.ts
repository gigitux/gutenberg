import type { ReleaseRule } from '../compatibility.ts';

export const privateMember: ReleaseRule = {
	field: 'requiredPrivateMembers',
	check( request, requiredNames, entry ) {
		const registered = entry.getRegisteredPrivateMemberNames();
		const missing = requiredNames.filter(
			( name ) => ! registered.has( name )
		);
		return missing.length
			? {
					status: 'fail',
					reason: `${ request } does not register ${ missing.join( ', ' ) } in its lock() call.`,
				}
			: { status: 'pass' };
	},
};
