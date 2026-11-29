import { pathToFileURL } from 'node:url';
import { unsupportedNodeMessage } from './node-runtime-check';

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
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
