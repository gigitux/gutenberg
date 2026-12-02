import type { ReleaseRule } from '../compatibility.ts';

export const publicExport: ReleaseRule = {
	field: 'requiredPublicExports',
	check( request, requiredNames, entry ) {
		const provided = entry.getPublicExportNames();
		const missing = requiredNames.filter(
			( name ) => ! provided.has( name )
		);
		return missing.length
			? {
					status: 'fail',
					reason: `${ request } is missing ${ missing.join( ', ' ) }.`,
				}
			: { status: 'pass' };
	},
};
