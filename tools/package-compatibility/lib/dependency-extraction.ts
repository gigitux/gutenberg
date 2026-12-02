import { fileURLToPath } from 'node:url';
import { readBundledRequests } from './analysis/dependency-extraction.ts';

export function getDepsToBundle() {
	const file = new URL(
		'../../../packages/dependency-extraction-webpack-plugin/lib/util.js',
		import.meta.url
	);
	return readBundledRequests( fileURLToPath( file ) );
}
