import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import type { McpStdioServer } from '#infra/ai/runtime.js';
import { DEFAULT_SYSTEMS_ROOT } from '#domains/game-system/index.js';

/** What the MCP server process needs to serve the tools of one session. */
export type McpServerProcessOptions = {
  campaignId: string;
  dataFile: string;
  systemsRoot: string;
  systemId: string;
  systemVersion: string;
  sessionId: string;
  turnContextFile?: string;
};

/** The name the MCP server is registered under in the runtime's configuration. */
export const MCP_SERVER_NAME = 'codex_dm';

const require = createRequire(import.meta.url);
// A file path for the child process to run, not an import: use cases never import an app.
const MCP_SERVER_ENTRYPOINT = fileURLToPath(
  new URL('../../apps/mcp-server/main.ts', import.meta.url)
);
const TSX_LOADER_PATH = require.resolve('tsx');

/**
 * The stdio launch of the MCP server process for one session: the current Node binary runs the
 * TypeScript entrypoint through the tsx loader. `parseMcpServerArgs` reads the arguments back.
 */
export function buildMcpServerLaunch(
  options: Omit<McpServerProcessOptions, 'systemsRoot'> & { systemsRoot?: string }
): McpStdioServer {
  return {
    name: MCP_SERVER_NAME,
    command: process.execPath,
    args: [
      '--import',
      TSX_LOADER_PATH,
      MCP_SERVER_ENTRYPOINT,
      '--stdio',
      '--campaign-id',
      options.campaignId,
      '--data-file',
      options.dataFile,
      '--systems-root',
      options.systemsRoot ?? DEFAULT_SYSTEMS_ROOT,
      '--system-id',
      options.systemId,
      '--system-version',
      options.systemVersion,
      '--session-id',
      options.sessionId,
      ...(options.turnContextFile ? ['--turn-context-file', options.turnContextFile] : [])
    ]
  };
}

/** Reads the MCP server process arguments, without the leading `--import <loader> <entry>`. */
export function parseMcpServerArgs(argv: string[]): McpServerProcessOptions {
  let campaignId = '';
  let dataFile = '';
  let systemsRoot = '';
  let systemId = '';
  let systemVersion = '';
  let sessionId = '';
  let turnContextFile = '';

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];

    if (argument === '--stdio') {
      continue;
    }

    const value = argv[index + 1];

    if (!value) {
      throw new Error(`Missing value for argument: ${argument}`);
    }

    switch (argument) {
      case '--data-file':
        dataFile = value;
        index += 1;
        break;
      case '--campaign-id':
        campaignId = value;
        index += 1;
        break;
      case '--systems-root':
        systemsRoot = value;
        index += 1;
        break;
      case '--system-id':
        systemId = value;
        index += 1;
        break;
      case '--system-version':
        systemVersion = value;
        index += 1;
        break;
      case '--session-id':
        sessionId = value;
        index += 1;
        break;
      case '--turn-context-file':
        turnContextFile = value;
        index += 1;
        break;
      default:
        throw new Error(`Unknown argument: ${argument}`);
    }
  }

  if (!campaignId || !dataFile || !systemsRoot || !systemId || !systemVersion || !sessionId) {
    throw new Error(
      'Expected --campaign-id, --data-file, --systems-root, --system-id, --system-version, and --session-id'
    );
  }

  return {
    campaignId,
    dataFile,
    systemsRoot,
    systemId,
    systemVersion,
    sessionId,
    ...(turnContextFile ? { turnContextFile } : {})
  };
}
