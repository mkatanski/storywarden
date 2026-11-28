import { Injectable } from '@nestjs/common';
import type { CampaignContext, PackScopedRef } from '@storywarden/shared/domain';
import { AdvancementDerivedStateService } from '../advancement/advancement-derived-state.service';
import type { CharacterOwnerRef } from '../../domain/owned-collection.types';

/**
 * The powers a character is granted: the access refs among the outputs its advancement provider
 * compiled. A character without compiled state, or a campaign whose module lacks the advancement
 * capability, grants none.
 */
@Injectable()
export class AdvancementGrantedPowers {
  constructor(private readonly derivedState: AdvancementDerivedStateService) {}

  listGrantedPowerRefs(campaign: CampaignContext, owner: CharacterOwnerRef): PackScopedRef[] {
    if (!this.derivedState.isEnabled(campaign)) {
      return [];
    }

    const derivedState = this.derivedState.get(owner.id);

    if (!derivedState) {
      return [];
    }

    return derivedState.document.outputs.flatMap((output) =>
      output.kind === 'access_ref' ? [output.ref] : []
    );
  }
}
