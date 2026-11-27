import { pathToFileURL } from 'node:url';
import { parseMcpServerArgs } from '#composition/mcp-server-process.js';
import { startMcpServer } from '#mcp/server.js';
import { toErrorMessage } from '#shared/error-message.js';

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startMcpServer(parseMcpServerArgs(process.argv.slice(2))).catch((error: unknown) => {
    const message = toErrorMessage(error);

    console.error(message);
    process.exitCode = 1;
  });
}
