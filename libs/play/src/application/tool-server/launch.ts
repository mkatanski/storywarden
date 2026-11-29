import type { McpStdioServer } from '@storywarden/core/ai';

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
const MCP_SERVER_NAME = 'codex_dm';

/**
 * The stdio launch of the MCP server process for one session: the current Node binary runs the
 * built server at `entry`, which the app resolves and `PlayModule` provides (`McpServerEntry`)
 * because use cases never import an app. `parseMcpServerArgs` reads the arguments after the entry
 * back.
 */
export function buildMcpServerLaunch(
  entry: string,
  options: McpServerProcessOptions
): McpStdioServer {
  return {
    name: MCP_SERVER_NAME,
    command: process.execPath,
    args: [
      entry,
      '--stdio',
      '--campaign-id',
      options.campaignId,
      '--data-file',
      options.dataFile,
      '--systems-root',
      options.systemsRoot,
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

/** The paths the MCP server process takes when its arguments leave them out. */
export type McpServerPathDefaults = Pick<McpServerProcessOptions, 'dataFile' | 'systemsRoot'>;

/**
 * Reads the MCP server process arguments, without the leading entry. With `defaults`, which the
 * server resolves the way every app does (the database in the user's data directory, and the system
 * modules installed with it), `--data-file` and `--systems-root` are optional; without them, every
 * argument but the turn context file is required, as in the launch `buildMcpServerLaunch` writes.
 */
export function parseMcpServerArgs(
  argv: string[],
  defaults?: McpServerPathDefaults
): McpServerProcessOptions {
  let campaignId = '';
  let dataFile = defaults?.dataFile ?? '';
  let systemsRoot = defaults?.systemsRoot ?? '';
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

  const missing = Object.entries({
    '--campaign-id': campaignId,
    '--data-file': dataFile,
    '--systems-root': systemsRoot,
    '--system-id': systemId,
    '--system-version': systemVersion,
    '--session-id': sessionId
  }).flatMap(([argument, value]) => (value ? [] : [argument]));

  if (missing.length > 0) {
    throw new Error(`Missing arguments: ${missing.join(', ')}`);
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
