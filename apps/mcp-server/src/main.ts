import os from 'node:os';
import { pathToFileURL } from 'node:url';
import { bundledSystemsRoot, resolveDatabaseFile } from '@storywarden/core/config';
import { parseMcpServerArgs, type McpServerPathDefaults } from '@storywarden/play';
import { toErrorMessage } from '@storywarden/shared/util';
import { startMcpServer } from './server';

/**
 * Where the server finds the database and the system modules when its arguments do not say: the
 * data directory of the user's machine, unless `CODEX_DM_DATA_DIR` names another, as the TUI finds
 * it, and the modules installed with this bundle. Each is resolved only for a missing argument, so
 * the Codex launch, which names both, never reads the home folder.
 */
const defaultPaths: McpServerPathDefaults = {
  dataFile: () =>
    resolveDatabaseFile(process.env, { platform: process.platform, homeDir: os.homedir() }),
  systemsRoot: () => bundledSystemsRoot(import.meta.url)
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startMcpServer(parseMcpServerArgs(process.argv.slice(2), defaultPaths))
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
