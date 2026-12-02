import type { Project } from 'ts-morph';
import type { ProviderEntrypoint } from '../compatibility.ts';
import type { Manifest } from '../npm-artifacts.ts';
import { createJavaScriptProject } from './javascript-project.ts';
import { resolvePackageEntry } from './module-resolution.ts';
import { readPublicExportNames } from './public-exports.ts';
import { readRegisteredPrivateMemberNames } from './private-apis-lock.ts';

export function analyzeProvider( root: string, manifest: Manifest ) {
	let project: Project;
	const entries = new Map< string, ProviderEntrypoint >();

	return ( request: string ): ProviderEntrypoint | undefined => {
		const entry = resolvePackageEntry( root, manifest, request );
		if ( ! entry ) {
			return undefined;
		}
		let facts = entries.get( entry );
		if ( ! facts ) {
			project ??= createJavaScriptProject();
			let exported: Set< string >;
			let locked: Set< string >;
			facts = {
				getPublicExportNames: () =>
					( exported ??= readPublicExportNames(
						project,
						root,
						entry
					) ),
				getRegisteredPrivateMemberNames: () =>
					( locked ??= readRegisteredPrivateMemberNames(
						project,
						root,
						entry
					) ),
			};
			entries.set( entry, facts );
		}
		return facts;
	};
}
