import { pathToFileURL } from 'node:url';
import { Injectable } from '@nestjs/common';
import { PathEscapeError } from '@storywarden/core/filesystem';
import type { SystemModulePin } from '@storywarden/shared/domain';
import { SystemModuleCatalog } from '../application/ports/system-module-catalog.port';
import type { LoadedSystemModule } from '../application/system-module.types';
import { SystemModulePinMismatchError } from '../domain/system-module-pin-mismatch.error';
import { ModuleRef } from '../domain/value-objects/module-ref';
import { BuiltInAdvancementProviders } from './built-in-advancement-providers';
import { GameSystemsOptions } from '../application/game-systems-options';
import { discoverInstalledModules } from './module-discovery';
import { loadPinnedSystemModule } from './system-module.loader';

/**
 * The system modules installed under the systems root, each validated and loaded once per process
 * against the built-in advancement providers. A service that needs a campaign's pinned module
 * looks it up by the pin instead of holding it, so it can be a singleton.
 */
@Injectable()
export class GameSystemRegistry extends SystemModuleCatalog {
  private readonly loaded = new Map<string, LoadedSystemModule>();

  constructor(
    private readonly options: GameSystemsOptions,
    private readonly advancementProviders: BuiltInAdvancementProviders
  ) {
    super();
  }

  /**
   * The pins of the installed modules, from their `<id>/<version>/` folders, sorted by id and then
   * version. It reads the systems root on every call, so it lists a module installed meanwhile.
   */
  override installed(): SystemModulePin[] {
    return discoverInstalledModules(pathToFileURL(this.options.systemsRoot)).map((entry) => ({
      systemModuleId: entry.id,
      systemModuleVersion: entry.version
    }));
  }

  /**
   * Every installed module a campaign can be pinned to, each loaded on its first lookup, in the
   * order of `installed`. A folder that escapes the systems root (through a symbolic link) or holds
   * a module of another pin is left out, so it cannot break the list; `get` reports it to a
   * campaign pinned to it. Any other failure, such as a module that fails validation, throws.
   */
  override list(): LoadedSystemModule[] {
    return this.installed().flatMap((pin) => {
      try {
        return [this.get(pin)];
      } catch (error) {
        if (error instanceof PathEscapeError || error instanceof SystemModulePinMismatchError) {
          return [];
        }

        throw error;
      }
    });
  }

  /**
   * The module of `pin`, loaded on its first lookup and cached by `id@version`. An id or version
   * that escapes the systems root is refused, and so is a folder whose module names another id or
   * version in its manifest. A module that fails either check or validation stays out of the
   * cache, so the next lookup reports the failure again.
   */
  override get(pin: SystemModulePin): LoadedSystemModule {
    const key = ModuleRef.ofPin(pin).toString();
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

    if (module.id !== pin.systemModuleId || module.version !== pin.systemModuleVersion) {
      throw new SystemModulePinMismatchError(
        `System module folder ${pin.systemModuleId}/${pin.systemModuleVersion} holds ${ModuleRef.of(module.id, module.version).toString()}`
      );
    }

    this.loaded.set(key, module);
    return module;
  }
}
