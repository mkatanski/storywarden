import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { promiseTry } from '@storywarden/shared/util';
import { SystemModuleNotInstalledError } from '../../domain/system-module-not-installed.error';
import { ModuleRef } from '../../domain/value-objects/module-ref';
import { SystemModuleCatalog } from '../ports/system-module-catalog.port';
import type { LoadedSystemModule } from '../system-module.types';
import { GetSystemModuleQuery } from './get-system-module.query';

/**
 * Checks that a module folder of the pin is installed, then loads it through the catalog. A pin
 * without a folder fails with `SystemModuleNotInstalledError`; a folder whose module fails to load
 * fails with the loader's error.
 */
@QueryHandler(GetSystemModuleQuery)
export class GetSystemModuleHandler implements IQueryHandler<GetSystemModuleQuery> {
  constructor(private readonly systems: SystemModuleCatalog) {}

  execute({ pin }: GetSystemModuleQuery): Promise<LoadedSystemModule> {
    return promiseTry(() => {
      const module = ModuleRef.ofPin(pin);
      const installed = this.systems
        .installed()
        .some((candidate) => module.equals(ModuleRef.ofPin(candidate)));

      if (!installed) {
        throw new SystemModuleNotInstalledError(module);
      }

      return this.systems.get(pin);
    });
  }
}
