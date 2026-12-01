import type { PackScopedRef } from '@storywarden/shared/domain';
import { toErrorMessage } from '@storywarden/shared/util';
import type { EncounterEntityDerivedCacheError } from './encounter-entity-derived-cache.error';

/**
 * The advancement provider of the campaign's pinned module cannot compute the derived cache of a
 * creature the GM asked to bring into an encounter, so its resources cannot start and no encounter
 * entity was created: the instantiation wrote nothing, and the entity id the provider's failure
 * names belongs to no entity. The message names the blueprint and the provider instead, and says
 * what to do next; the provider's failure is the cause.
 */
export class EncounterBlueprintNotInstantiableError extends Error {
  override readonly name = 'EncounterBlueprintNotInstantiableError';

  constructor(
    readonly blueprintRef: PackScopedRef,
    failure: EncounterEntityDerivedCacheError
  ) {
    const { kind, id } = blueprintRef;

    super(
      `Cannot instantiate ${kind} ${id}: advancement provider ${failure.failure.providerId} ` +
        `cannot compute its derived cache: ${toErrorMessage(failure.cause)}. No encounter entity ` +
        `was created. Instantiate another creature, or tell the campaign's owner that the ` +
        `module's ${kind} record "${id}" needs fixing.`,
      { cause: failure }
    );
  }
}
