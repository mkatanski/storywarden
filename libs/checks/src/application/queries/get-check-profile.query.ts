import { Query } from '@nestjs/cqrs';
import type { CampaignContext } from '@storywarden/shared/domain';
import type { CheckProfileKind, CheckProfileOf } from '../../domain/check.types';

/**
 * The resolution profile `profileId` of the module the campaign is pinned to, which must resolve
 * requests of `kind`.
 */
export class GetCheckProfileQuery<K extends CheckProfileKind = CheckProfileKind> extends Query<
  CheckProfileOf<K>
> {
  constructor(
    readonly campaign: CampaignContext,
    readonly profileId: string,
    readonly kind: K
  ) {
    super();
  }
}
