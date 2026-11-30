import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { unsupportedNodeMessage } from './node-runtime-check';

/**
 * Whether Node runs this module as the program, rather than something else importing it. Node gives
 * the program the URL of its real path, so the path it was started with resolves its symbolic links
 * first: an install reached through a link, such as a Claude Desktop extension in a folder behind
 * one, would otherwise exit without a word.
 */
function isProgram(entry: string | undefined): boolean {
  return entry !== undefined && import.meta.url === pathToFileURL(realpathSync(entry)).href;
}

if (isProgram(process.argv[1])) {
  const unsupported = unsupportedNodeMessage(process);

  if (unsupported) {
    console.error(unsupported);
    process.exitCode = 1;
  } else {
    // The server's code is loaded only after the check: it imports node:sqlite, which a Node
    // without it fails to load before any code runs. The bundle keeps it in a chunk of its own,
    // so this entry imports nothing that needs node:sqlite.
    const { launchMcpServer } = await import('./launch');

    launchMcpServer(import.meta.url);
  }
}
