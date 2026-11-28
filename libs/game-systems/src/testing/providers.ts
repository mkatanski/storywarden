import type { ModuleCheckDeps } from '../application/authoring/module-check';
import { BuiltInAdvancementProviders } from '../infrastructure/built-in-advancement-providers';
import { FileSystemModuleInspector } from '../infrastructure/filesystem-module-inspector';
import { GameSystemRegistry } from '../infrastructure/game-system-registry';
import { GameSystemsOptions } from '../infrastructure/game-systems-options';
import { REPO_SYSTEMS_ROOT } from './systems-root';

/** The built-in provider registry, for specs that load or inspect a module without a context. */
export const builtInAdvancementProviders = new BuiltInAdvancementProviders().registry;

/** What module-check runs with outside specs: the filesystem inspector and the built-in providers. */
export const builtInModuleCheck: ModuleCheckDeps = {
  inspector: new FileSystemModuleInspector(),
  advancementProviders: builtInAdvancementProviders
};

/**
 * The registry `GameSystemsModule` provides, built without a context over the modules under
 * `systemsRoot`, by default the repository's `systems/`.
 */
export function createGameSystemRegistry(systemsRoot = REPO_SYSTEMS_ROOT): GameSystemRegistry {
  return new GameSystemRegistry(
    new GameSystemsOptions(systemsRoot),
    new BuiltInAdvancementProviders()
  );
}
