import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { promiseTry } from '@storywarden/shared/util';
import type { PlayBundle } from '../../domain/rules-lookup.types';
import { RulesRepository } from '../ports/rules.repository';
import { RulesSystemSource } from '../ports/rules-system-source.port';
import { pinnedRulesPackId } from '../rules-pack';
import { GetPlayBundleQuery } from './get-play-bundle.query';

/** Builds the bundle from the pinned pack only. */
@QueryHandler(GetPlayBundleQuery)
export class GetPlayBundleHandler implements IQueryHandler<GetPlayBundleQuery> {
  constructor(
    private readonly rules: RulesRepository,
    private readonly systems: RulesSystemSource
  ) {}

  execute({ campaign, request }: GetPlayBundleQuery): Promise<PlayBundle | null> {
    return promiseTry(() =>
      this.rules.buildPlayBundle({ packId: pinnedRulesPackId(this.systems, campaign), ...request })
    );
  }
}
