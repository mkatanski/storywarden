import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { promiseTry } from '@storywarden/shared/util';
import { SystemModuleCatalog } from '../ports/system-module-catalog.port';
import type { LoadedSystemModule } from '../system-module.types';
import { ListInstalledSystemsQuery } from './list-installed-systems.query';

/**
 * Lists the catalog's modules. It reads the systems root on every call, so it lists a module
 * installed meanwhile.
 */
@QueryHandler(ListInstalledSystemsQuery)
export class ListInstalledSystemsHandler implements IQueryHandler<ListInstalledSystemsQuery> {
  constructor(private readonly systems: SystemModuleCatalog) {}

  execute(): Promise<LoadedSystemModule[]> {
    return promiseTry(() => this.systems.list());
  }
}
