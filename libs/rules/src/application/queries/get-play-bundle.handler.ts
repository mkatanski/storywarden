import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { promiseTry } from '@storywarden/shared/util';
import type { PlayBundle } from '../../domain/rules-lookup.types';
import { RulesRepository } from '../ports/rules.repository';
import { RulesSystemSource } from '../ports/rules-system-source.port';
import { pinnedRulesPackId } from '../rules-pack';
import { GetPlayBundleQuery } from './get-play-bundle.query';

/**
 * Builds the bundle from the pinned pack only. The pinned pack id is set after the request, so a
 * request that carries a `packId` of its own cannot override it.
 */
@QueryHandler(GetPlayBundleQuery)
export class GetPlayBundleHandler implements IQueryHandler<GetPlayBundleQuery> {
  constructor(
    private readonly rules: RulesRepository,
    private readonly systems: RulesSystemSource
  ) {}

  execute({ campaign, request }: GetPlayBundleQuery): Promise<PlayBundle | null> {
    return promiseTry(() =>
      this.rules.buildPlayBundle({ ...request, packId: pinnedRulesPackId(this.systems, campaign) })
    );
  }
}
