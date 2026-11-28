import type { ModuleRef } from './value-objects/module-ref';

/** No installed module folder matches the module a campaign is pinned to. */
export class SystemModuleNotInstalledError extends Error {
  override readonly name = 'SystemModuleNotInstalledError';

  constructor(module: ModuleRef) {
    super(`Installed system not found: ${module.toString()}`);
  }
}
