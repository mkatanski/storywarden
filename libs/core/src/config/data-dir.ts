import path from 'node:path';
import type { EnvInput } from './env-input';

/** The folder of the per-user data directory, inside the operating system's data folder. */
const DATA_DIR_NAME = 'Storywarden';

/** The variable that names the data directory instead of the per-user default. */
const DATA_DIR_ENV = 'STORYWARDEN_DATA_DIR';

/** The database file in the data directory. */
const DATABASE_FILE_NAME = 'storywarden.sqlite';

/**
 * The machine an app runs on, as far as the default data directory depends on it. Only an app's
 * entry point reads it from the process (`process.platform`, `os.homedir()`); specs pass their own.
 */
export type UserMachine = {
  readonly platform: NodeJS.Platform;
  readonly homeDir: string;
};

/** The trimmed value of the variable `name` in `env`, or `undefined` when it is unset or blank. */
function readEnvPath(env: EnvInput, name: string) {
  return env[name]?.trim() || undefined;
}

/**
 * The per-user data directory of the machine's platform: `Library/Application Support` in the
 * home folder on macOS, `%APPDATA%` on Windows, and `$XDG_DATA_HOME` (by default
 * `~/.local/share`) on Linux and the other Unix platforms. The XDG base directory spec ignores a
 * relative `XDG_DATA_HOME`. Paths are joined in the platform's own style, so a spec on one
 * platform can check another's.
 */
function defaultDataDir(env: EnvInput, { platform, homeDir }: UserMachine) {
  if (platform === 'darwin') {
    return path.posix.join(homeDir, 'Library', 'Application Support', DATA_DIR_NAME);
  }

  if (platform === 'win32') {
    const appData = readEnvPath(env, 'APPDATA') ?? path.win32.join(homeDir, 'AppData', 'Roaming');

    return path.win32.join(appData, DATA_DIR_NAME);
  }

  const xdgDataHome = readEnvPath(env, 'XDG_DATA_HOME');
  const dataHome =
    xdgDataHome && path.posix.isAbsolute(xdgDataHome)
      ? xdgDataHome
      : path.posix.join(homeDir, '.local', 'share');

  return path.posix.join(dataHome, DATA_DIR_NAME);
}

/**
 * The data directory, where the database and the campaign files live: the folder
 * `STORYWARDEN_DATA_DIR` names, as it is given, or else the per-user data directory of `machine`.
 * Every app finds it here, so the TUI and the MCP server open the same database by default. A
 * relative `STORYWARDEN_DATA_DIR` (`.storywarden-data` in development) is left to the caller to
 * resolve against the working directory. Without the variable and without a machine there is no
 * default, so it fails.
 */
export function resolveDataDir(env: EnvInput, machine?: UserMachine): string {
  const configured = readEnvPath(env, DATA_DIR_ENV);

  if (configured !== undefined) {
    return configured;
  }

  if (machine === undefined) {
    throw new Error(
      `${DATA_DIR_ENV} is not set, and without the platform and home folder there is no default data directory`
    );
  }

  return defaultDataDir(env, machine);
}

/** The database file in a data directory; one process opens one connection to it. */
export function databaseFileIn(dataDir: string): string {
  return path.join(dataDir, DATABASE_FILE_NAME);
}

/**
 * The database file in the data directory `resolveDataDir` finds, resolved against the working
 * directory.
 */
export function resolveDatabaseFile(env: EnvInput, machine?: UserMachine): string {
  return databaseFileIn(path.resolve(resolveDataDir(env, machine)));
}
