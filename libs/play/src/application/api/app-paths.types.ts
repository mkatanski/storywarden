/**
 * Where the files an app runs with are. Each app resolves them from its own location and hands them
 * to `PlayModule.forRoot`, which provides them to the use cases (`GameSystemsOptions`); the use
 * cases never compute a path from their own source file, because a bundle moves that file out of
 * the source tree.
 */
export type AppPaths = {
  /** The folder of installed system modules, the workspace's `systems/`. */
  readonly systemsRoot: string;
};
