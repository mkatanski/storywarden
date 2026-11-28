import { pathToFileURL } from 'node:url';
import { parseMcpServerArgs } from '@storywarden/play';
import { startMcpServer } from './server';
import { toErrorMessage } from '@storywarden/shared/util';

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startMcpServer(parseMcpServerArgs(process.argv.slice(2)))
    .then((tools) => {
      // Codex ends the session by closing stdin; the database connection closes with it.
      process.stdin.once('end', () => {
        void tools.close();
      });
    })
    .catch((error: unknown) => {
      const message = toErrorMessage(error);

      console.error(message);
      process.exitCode = 1;
    });
}
