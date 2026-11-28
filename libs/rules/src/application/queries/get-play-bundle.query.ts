import { Query } from '@nestjs/cqrs';
import type { CampaignContext } from '@storywarden/shared/domain';
import type { PlayBundle, PlayBundleRequest } from '../../domain/rules-lookup.types';

/**
 * The bounded play bundle that the recipe the request names assembles around its focus refs, from
 * the rules pack of the module the campaign is pinned to; null when the pack has no such recipe.
 */
export class GetPlayBundleQuery extends Query<PlayBundle | null> {
  constructor(
    readonly campaign: CampaignContext,
    readonly request: PlayBundleRequest
  ) {
    super();
  }
}
