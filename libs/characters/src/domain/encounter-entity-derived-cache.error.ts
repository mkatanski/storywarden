import type { PackScopedRef } from '@storywarden/shared/domain';
import { toErrorMessage } from '@storywarden/shared/util';

/** What a failed derived cache names: the entity, its blueprint, and the provider. */
export type EncounterEntityDerivedCacheFailure = {
  entityId: string;
  displayName: string;
  blueprintRef: PackScopedRef;
  providerId: string;
  providerVersion: string;
};

/**
 * An encounter entity's advancement provider failed to compute its derived cache, for example
 * because the compendium entry it was instantiated from lacks a number the provider reads. The
 * message names the entity and that entry, so the module's author knows which record to fix; the
 * error keeps the failure, as `DerivedStateCompileError` does, and the provider's error is the
 * cause.
 */
export class EncounterEntityDerivedCacheError extends Error {
  override readonly name = 'EncounterEntityDerivedCacheError';

  constructor(
    readonly failure: EncounterEntityDerivedCacheFailure,
    cause: unknown
  ) {
    const { blueprintRef } = failure;

    super(
      `Advancement provider ${failure.providerId} cannot compute the derived cache of encounter entity "${failure.displayName}" (${failure.entityId}, ${blueprintRef.kind} ${blueprintRef.id}): ${toErrorMessage(cause)}`,
      { cause }
    );
  }
}
