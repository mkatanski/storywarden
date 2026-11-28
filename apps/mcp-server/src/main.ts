import { pathToFileURL } from 'node:url';
import { parseMcpServerArgs } from '@storywarden/play';
import { startMcpServer } from './server';
import { toErrorMessage } from '@storywarden/shared/util';

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startMcpServer(parseMcpServerArgs(process.argv.slice(2))).catch((error: unknown) => {
    const message = toErrorMessage(error);

    console.error(message);
    process.exitCode = 1;
  });
}
