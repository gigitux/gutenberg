import { Project, ts } from 'ts-morph';

export function createJavaScriptProject() {
	return new Project( {
		compilerOptions: {
			allowJs: true,
			noLib: true,
			module: ts.ModuleKind.ESNext,
			moduleResolution: ts.ModuleResolutionKind.Bundler,
			noDtsResolution: true,
			types: [],
		},
		skipFileDependencyResolution: true,
	} );
}
