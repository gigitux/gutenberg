import type { ConsumerRequirements, Verdict } from './report.ts';

/** An API use observed in the published consumer bundle. */
export type ApiUse =
	| { kind: 'public-export' | 'private-member'; name: string }
	| { kind: 'unknown'; reason: string };

export type RuleKind = Exclude< ApiUse[ 'kind' ], 'unknown' >;

/** API names collected across consumer files for one dependency import path. */
export type ImportRequirement = {
	members: Map< RuleKind, Set< string > >;
	unknownReason?: string;
};

/** APIs available at the requested browser entrypoint of one dependency release. */
export type ProviderEntrypoint = {
	/** Reads the ES module export names this entrypoint provides, including local re-exports. */
	getPublicExportNames: () => ReadonlySet< string >;
	/** Reads the keys registered by the WordPress private API `lock()` call reachable from this entrypoint. */
	getRegisteredPrivateMemberNames: () => ReadonlySet< string >;
};

/** Looks up the browser entrypoint for an exact package specifier in one release. */
export type ProviderLookup = (
	request: string
) => ProviderEntrypoint | undefined;

export type ReleaseRule = {
	/** Selects the consumer names this rule compares with the provider entrypoint. */
	field: Exclude< keyof ConsumerRequirements, 'request' >;
	check: (
		request: string,
		requiredNames: readonly string[],
		entry: ProviderEntrypoint
	) => Verdict;
};
