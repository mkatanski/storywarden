import { pathToFileURL } from 'node:url';
import { Injectable } from '@nestjs/common';
import {
  BuiltInAdvancementProviders,
  checkInstalledModules,
  GameSystemsOptions,
  ModuleInspector,
  type ModuleCheckRun,
  type ModuleTarget
} from '@storywarden/game-systems';

/**
 * Checks the modules installed under the context's systems root the way runtime boot loads them,
 * against the built-in advancement providers, and then their authoring examples.
 */
@Injectable()
export class ModuleCheckRunner {
  constructor(
    private readonly options: GameSystemsOptions,
    private readonly inspector: ModuleInspector,
    private readonly advancementProviders: BuiltInAdvancementProviders
  ) {}

  /** Checks every installed module, or the one `target` names. */
  check(target?: ModuleTarget): ModuleCheckRun {
    return checkInstalledModules({
      systemsRoot: pathToFileURL(this.options.systemsRoot),
      target,
      inspector: this.inspector,
      advancementProviders: this.advancementProviders.registry
    });
  }
}
