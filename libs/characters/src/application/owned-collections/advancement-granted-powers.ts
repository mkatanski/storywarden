import type { PackScopedRef } from '@storywarden/shared/domain';
import type { AdvancementDerivedStateService } from '../advancement/advancement-derived-state.service';
import type { CharacterOwnerRef } from '../../domain/owned-collection.types';

/**
 * The powers a character is granted: the access refs among the outputs its advancement provider
 * compiled. A character without compiled state, or a system without the advancement capability,
 * grants none.
 */
export class AdvancementGrantedPowers {
  constructor(
    private readonly derivedState: Pick<AdvancementDerivedStateService, 'get'> | undefined
  ) {}

  listGrantedPowerRefs(owner: CharacterOwnerRef): PackScopedRef[] {
    const derivedState = this.derivedState?.get(owner.id);

    if (!derivedState) {
      return [];
    }

    return derivedState.document.outputs.flatMap((output) =>
      output.kind === 'access_ref' ? [output.ref] : []
    );
  }
}
