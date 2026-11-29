// Public API of @storywarden/core/config: the app configuration read from the environment, the
// module that provides it, and where an app finds its data directory and its system modules.
export { AppConfig } from './app-config';
export { ConfigModule } from './config.module';
export { databaseFileIn, resolveDatabaseFile, resolveDataDir } from './data-dir';
export type { UserMachine } from './data-dir';
export type { EnvInput } from './env';
export { loadConfig } from './env';
export { bundledSystemsRoot } from './systems-root';
