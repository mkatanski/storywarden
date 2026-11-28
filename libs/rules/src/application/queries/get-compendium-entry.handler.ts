import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { promiseTry } from '@storywarden/shared/util';
import type { CompendiumRecord } from '../../domain/rules-lookup.types';
import { RulesRepository } from '../ports/rules.repository';
import { RulesSystemSource } from '../ports/rules-system-source.port';
import { pinnedRulesPackId } from '../rules-pack';
import { GetCompendiumEntryQuery } from './get-compendium-entry.query';

/**
 * Looks the record up in the pinned pack only. The pinned pack id is set after the request, so a
 * request that carries a `packId` of its own cannot override it.
 */
@QueryHandler(GetCompendiumEntryQuery)
export class GetCompendiumEntryHandler implements IQueryHandler<GetCompendiumEntryQuery> {
  constructor(
    private readonly rules: RulesRepository,
    private readonly systems: RulesSystemSource
  ) {}

  execute({ campaign, request }: GetCompendiumEntryQuery): Promise<CompendiumRecord | null> {
    return promiseTry(() =>
      this.rules.getCompendiumEntry({
        ...request,
        packId: pinnedRulesPackId(this.systems, campaign)
      })
    );
  }
}
