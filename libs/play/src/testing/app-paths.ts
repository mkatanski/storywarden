import type { AppPaths } from '../application/api/app-paths.types';
import { REPO_SYSTEMS_ROOT } from '@storywarden/game-systems/testing';

/** The paths an app resolves from its bundle, for tests that run from the source tree. */
export const testAppPaths: AppPaths = {
  systemsRoot: REPO_SYSTEMS_ROOT
};
