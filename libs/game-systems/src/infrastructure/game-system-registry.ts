import { pathToFileURL } from 'node:url';
import { Injectable } from '@nestjs/common';
import type { SystemModulePin } from '@storywarden/shared/domain';
import type { LoadedSystemModule } from '../application/system-module.types';
import { BuiltInAdvancementProviders } from './built-in-advancement-providers';
import { GameSystemsOptions } from './game-systems-options';
import { discoverInstalledModules } from './module-discovery';
import { loadPinnedSystemModule } from './system-module.loader';

/**
 * The system modules installed under the systems root, each validated and loaded once per process
 * against the built-in advancement providers. A service that needs a campaign's pinned module
 * looks it up by the pin instead of holding it, so it can be a singleton.
 */
@Injectable()
export class GameSystemRegistry {
  private readonly loaded = new Map<string, LoadedSystemModule>();

  constructor(
    private readonly options: GameSystemsOptions,
    private readonly advancementProviders: BuiltInAdvancementProviders
  ) {}

  /**
   * The pins of the installed modules, from their `<id>/<version>/` folders, sorted by id and then
   * version. It reads the systems root on every call, so it lists a module installed meanwhile.
   */
  installed(): SystemModulePin[] {
    return discoverInstalledModules(pathToFileURL(this.options.systemsRoot)).map((entry) => ({
      systemModuleId: entry.id,
      systemModuleVersion: entry.version
    }));
  }

  /** Every installed module, each loaded on its first lookup, in the order of `installed`. */
  list(): LoadedSystemModule[] {
    return this.installed().map((pin) => this.get(pin));
  }

  /**
   * The module of `pin`, loaded on its first lookup and cached by `id@version`. An id or version
   * that escapes the systems root is refused, and a module that fails validation throws its
   * diagnostics and stays out of the cache, so the next lookup reports them again.
   */
  get(pin: SystemModulePin): LoadedSystemModule {
    const key = `${pin.systemModuleId}@${pin.systemModuleVersion}`;
    const cached = this.loaded.get(key);

    if (cached) {
      return cached;
    }

    const module = loadPinnedSystemModule(
      this.options.systemsRoot,
      pin.systemModuleId,
      pin.systemModuleVersion,
      this.advancementProviders.registry
    );

    this.loaded.set(key, module);
    return module;
  }
}
