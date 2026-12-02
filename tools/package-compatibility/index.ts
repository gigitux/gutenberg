import { error as writeError } from 'node:console';
import { runCli } from './lib/cli.ts';
import { checkPeerRanges } from './lib/peer-ranges.ts';

try {
	process.exitCode = await runCli( process.argv.slice( 2 ), checkPeerRanges );
} catch ( error ) {
	writeError( error instanceof Error ? error.message : String( error ) );
	process.exitCode = 2;
}
