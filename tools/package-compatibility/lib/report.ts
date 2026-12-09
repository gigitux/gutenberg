/** Requirements for one dependency import path, serialized under `requires` in the report. */
export type ConsumerRequirements = {
	/** Package specifier as imported, including any subpath, such as `@wordpress/components/icons`. */
	request: string;
	/**
	 * Public export names the consumer needs. Both `import { Button as Control }`
	 * and a namespace read `ui.Button` require `Button`. A default import requires `default`.
	 */
	requiredPublicExports: string[];
	/** Keys the consumer reads from an unlocked private API object, such as `Badge` in `unlock( controls ).Badge`. */
	requiredPrivateMembers?: string[];
};

export type Verdict =
	| { status: 'pass' }
	| { status: 'fail'; reason: string }
	| { status: 'unverified'; reason: string };

export type ReleaseCheck = { version: string } & Verdict;

export type DependencyReport = {
	name: string;
	declaredRange?: string;
	existingPeerRange?: string;
	requires: ConsumerRequirements[];
	checked: ReleaseCheck[];
	status: 'verified' | 'incompatible' | 'unverified';
	minimumVerified?: string;
	suggestedPeerRange?: string;
	reason?: string;
};

export type AllowlistedPath = {
	package: string;
	relativePath: string;
	reason: string;
};
export type SkippedPath = AllowlistedPath & { file: string };

export type PackageVersion = { name: string; version: string };

export type AllowlistIssue = AllowlistedPath & {
	status: 'unmatched' | 'unnecessary';
};

export type PackageReport = PackageVersion & {
	dependencies: DependencyReport[];
	skippedPaths?: SkippedPath[];
	staleAllowlist?: AllowlistIssue[];
};
