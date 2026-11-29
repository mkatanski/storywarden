import type { PackScopedRef } from '@storywarden/shared/domain';
import type { CharacterOwnerRef } from '../owned-collection.types';

/**
 * `owner` no longer has `powerRef` prepared: at the owner's request, or because a reconciliation
 * found it no longer granted.
 */
export class PowerUnpreparedEvent {
  constructor(
    readonly owner: CharacterOwnerRef,
    readonly powerRef: PackScopedRef
  ) {}
}
