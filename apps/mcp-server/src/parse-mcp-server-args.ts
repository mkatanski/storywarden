import type { McpServerProcessOptions } from './mcp-server-args';

/**
 * How the process resolves a path its arguments leave out. Each is called only for a missing
 * argument, so arguments that name both paths resolve nothing that could fail.
 */
export type McpServerPathDefaults = {
  readonly dataFile: () => string;
  readonly systemsRoot: () => string;
};

/**
 * Reads the process arguments, without the leading entry. With `defaults`, which the server
 * resolves the way every app does (the database in the user's data directory, and the system
 * modules installed with it), `--data-file` and `--systems-root` are optional; without them, every
 * argument is required. `--stdio` is accepted and ignored: the server always serves on stdio.
 */
export function parseMcpServerArgs(
  argv: string[],
  defaults?: McpServerPathDefaults
): McpServerProcessOptions {
  let campaignId = '';
  let dataFile = '';
  let systemsRoot = '';
  let systemId = '';
  let systemVersion = '';
  let sessionId = '';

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
      default:
        throw new Error(`Unknown argument: ${argument}`);
    }
  }

  if (defaults) {
    dataFile ||= defaults.dataFile();
    systemsRoot ||= defaults.systemsRoot();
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

  return { campaignId, dataFile, systemsRoot, systemId, systemVersion, sessionId };
}
