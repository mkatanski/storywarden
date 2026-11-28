import type { PackScopedRef } from '@storywarden/shared/domain';
import type { CharacterOwnerRef } from '../owned-collection.types';

/** `owner` prepared the granted power `powerRef`, or kept it prepared when it already was. */
export class PowerPreparedEvent {
  constructor(
    readonly owner: CharacterOwnerRef,
    readonly powerRef: PackScopedRef
  ) {}
}
