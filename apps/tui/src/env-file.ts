import { parseEnv } from 'node:util';
import { toErrorMessage } from '@storywarden/shared/util';

/** Reads a file as text. It throws as `fs.readFileSync` does, with the system error `code`. */
export type ReadTextFile = (file: string) => string;

/**
 * Loads the `.env` file at `file` into `env`, if there is one. The file is optional: an installed
 * TUI starts in any folder, with its settings in its environment. A variable `env` already sets
 * keeps its value, even a blank one, as with `process.loadEnvFile`.
 *
 * Node's parser skips a line that sets no variable instead of rejecting the file, so only a file
 * that exists but cannot be read fails, with an error that names it. The file is read once instead
 * of checked and then loaded with `process.loadEnvFile`, which reports an unreadable file as a
 * missing one.
 */
export function loadOptionalEnvFile(
  env: NodeJS.ProcessEnv,
  file: string,
  readTextFile: ReadTextFile
): void {
  const content = readEnvFile(file, readTextFile);

  if (content === undefined) {
    return;
  }

  for (const [name, value] of Object.entries(parseEnv(content))) {
    if (value !== undefined && !Object.hasOwn(env, name)) {
      env[name] = value;
    }
  }
}

/** The text of the file, or `undefined` when there is no file. */
function readEnvFile(file: string, readTextFile: ReadTextFile): string | undefined {
  try {
    return readTextFile(file);
  } catch (error) {
    if (isMissingFile(error)) {
      return undefined;
    }

    throw new Error(
      `Cannot read the .env file ${file} (${toErrorMessage(error)}). The file is optional: fix it or remove it.`,
      { cause: error }
    );
  }
}

function isMissingFile(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}
