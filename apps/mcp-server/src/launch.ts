import os from 'node:os';
import type { INestApplicationContext } from '@nestjs/common';
import { bundledSystemsRoot, resolveDatabaseFile } from '@storywarden/core/config';
import { GameDatabase } from '@storywarden/core/database';
import { toErrorMessage } from '@storywarden/shared/util';
import { parseMcpServerArgs, type McpServerPathDefaults } from './parse-mcp-server-args';
import { startMcpServer } from './server';

/**
 * Where the server finds the database and the system modules when its arguments do not say: the
 * data directory of the user's machine, unless `STORYWARDEN_DATA_DIR` names another, as the TUI
 * finds it, and the modules installed with the bundle at `bundleUrl`. Each is resolved only for a
 * missing argument, so arguments that name both never read the home folder. Neither depends on the
 * working directory, which is `/` when Claude Desktop starts the server.
 */
function defaultPaths(bundleUrl: string): McpServerPathDefaults {
  return {
    dataFile: () =>
      resolveDatabaseFile(process.env, { platform: process.platform, homeDir: os.homedir() }),
    systemsRoot: () => bundledSystemsRoot(bundleUrl)
  };
}

/**
 * Closes the database connection when the process exits, however it exits. Claude Desktop stops
 * the server with `SIGTERM` and ends the process at once, before Nest's asynchronous shutdown
 * hooks run; an `exit` listener runs synchronously, and closing the last connection checkpoints the
 * write-ahead log. After a shutdown that closed the context, the connection is closed already.
 */
function closeDatabaseOnExit(app: INestApplicationContext): void {
  const { connection } = app.get(GameDatabase);

  process.once('exit', () => {
    if (connection.isOpen) {
      connection.close();
    }
  });
}

/**
 * Starts the server with the process's arguments on stdio; `bundleUrl` is the entry's
 * `import.meta.url`. A failure to start is printed and sets the exit code.
 */
export function launchMcpServer(bundleUrl: string): void {
  startMcpServer(parseMcpServerArgs(process.argv.slice(2), defaultPaths(bundleUrl)))
    .then((app) => {
      closeDatabaseOnExit(app);
      // The client ends the session by closing stdin, and a process can also be told to stop or be
      // interrupted; either way the application context closes, and the database connection with it.
      app.enableShutdownHooks(['SIGTERM', 'SIGHUP', 'SIGINT']);
      process.stdin.once('end', () => {
        void app.close();
      });
      console.error('Storywarden MCP server running on stdio');
    })
    .catch((error: unknown) => {
      console.error(toErrorMessage(error));
      process.exitCode = 1;
    });
}
