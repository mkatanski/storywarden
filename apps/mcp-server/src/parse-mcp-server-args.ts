import type { McpServerPaths } from './mcp-server-args';

/**
 * How the process resolves a path its arguments leave out. Each is called only for a missing
 * argument, so arguments that name both paths resolve nothing that could fail.
 */
export type McpServerPathDefaults = {
  readonly dataFile: () => string;
  readonly systemsRoot: () => string;
};

/**
 * Reads the process arguments, without the leading entry. Every argument is optional:
 * `--data-file` and `--systems-root` override the paths the server resolves the way every app does
 * (`defaults`: the database in the user's data directory, and the system modules installed with
 * it). `--stdio` is accepted and ignored: the server always serves on stdio.
 */
export function parseMcpServerArgs(
  argv: string[],
  defaults: McpServerPathDefaults
): McpServerPaths {
  let dataFile = '';
  let systemsRoot = '';

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];

    if (argument === '--stdio') {
      continue;
    }

    if (argument !== '--data-file' && argument !== '--systems-root') {
      throw new Error(`Unknown argument: ${argument}`);
    }

    const value = argv[index + 1];

    if (!value) {
      throw new Error(`Missing value for argument: ${argument}`);
    }

    if (argument === '--data-file') {
      dataFile = value;
    } else {
      systemsRoot = value;
    }

    index += 1;
  }

  return {
    dataFile: dataFile || defaults.dataFile(),
    systemsRoot: systemsRoot || defaults.systemsRoot()
  };
}
