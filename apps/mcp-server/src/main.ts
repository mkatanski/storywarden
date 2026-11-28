import { pathToFileURL } from 'node:url';
import { parseMcpServerArgs } from '@storywarden/play';
import { toErrorMessage } from '@storywarden/shared/util';
import { startMcpServer } from './server';

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startMcpServer(parseMcpServerArgs(process.argv.slice(2)))
    .then((app) => {
      // Codex ends the session by closing stdin, and a process can also be told to stop or be
      // interrupted; either way the application context closes, and the database connection with it.
      app.enableShutdownHooks(['SIGTERM', 'SIGHUP', 'SIGINT']);
      process.stdin.once('end', () => {
        void app.close();
      });
      console.error('codex-dm MCP server running on stdio');
    })
    .catch((error: unknown) => {
      console.error(toErrorMessage(error));
      process.exitCode = 1;
    });
}
