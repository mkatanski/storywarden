import { pathToFileURL } from 'node:url';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { AdvancementProviders } from '@storywarden/characters';
import { promiseTry } from '@storywarden/shared/util';
import { checkInstalledModules, type ModuleCheckRun } from '../authoring/module-check';
import { GameSystemsOptions } from '../game-systems-options';
import { ModuleInspector } from '../ports/module-inspector.port';
import { CheckModulesQuery } from './check-modules.query';

/**
 * Checks the modules under the configured systems root through the module inspector, against the
 * advancement providers the platform ships: a module may name only a provider they hold.
 */
@QueryHandler(CheckModulesQuery)
export class CheckModulesHandler implements IQueryHandler<CheckModulesQuery> {
  constructor(
    private readonly options: GameSystemsOptions,
    private readonly inspector: ModuleInspector,
    private readonly advancementProviders: AdvancementProviders
  ) {}

  execute({ target }: CheckModulesQuery): Promise<ModuleCheckRun> {
    return promiseTry(() =>
      checkInstalledModules({
        systemsRoot: pathToFileURL(this.options.systemsRoot),
        target,
        inspector: this.inspector,
        advancementProviders: this.advancementProviders.registry
      })
    );
  }
}
