import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { promiseTry } from '@storywarden/shared/util';
import type { CompendiumRecord } from '../../domain/rules-lookup.types';
import { RulesRepository } from '../ports/rules.repository';
import { RulesSystemSource } from '../ports/rules-system-source.port';
import { pinnedRulesPackId } from '../rules-pack';
import { GetCompendiumRecordsQuery } from './get-compendium-records.query';

/**
 * Searches the pinned pack only. The pinned pack id is set after the request, so a request that
 * carries a `packId` of its own cannot override it.
 */
@QueryHandler(GetCompendiumRecordsQuery)
export class GetCompendiumRecordsHandler implements IQueryHandler<GetCompendiumRecordsQuery> {
  constructor(
    private readonly rules: RulesRepository,
    private readonly systems: RulesSystemSource
  ) {}

  execute({ campaign, request }: GetCompendiumRecordsQuery): Promise<CompendiumRecord[]> {
    return promiseTry(() =>
      this.rules.searchCompendium({ ...request, packId: pinnedRulesPackId(this.systems, campaign) })
    );
  }
}
