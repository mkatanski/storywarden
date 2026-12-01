import type { PackScopedRef } from '@storywarden/shared/domain';
import type { CharacterOwnerRef } from '../owned-collection.types';

/**
 * `owner` no longer has `powerRef` prepared: at the owner's request, or because a reconciliation
 * found it no longer granted or no longer allowed by the pinned module's rules.
 */
export class PowerUnpreparedEvent {
  constructor(
    readonly owner: CharacterOwnerRef,
    readonly powerRef: PackScopedRef
  ) {}
}
