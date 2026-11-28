import type { RuntimeSubjectRef } from '@storywarden/shared/domain';
import type { EncounterBlueprint } from '../../domain/encounter-entity.types';

/**
 * Seeds a new encounter entity's runtime state from its blueprint. No system seeds any state yet,
 * so nothing binds this port, and a new entity starts without runtime state.
 */
export abstract class EncounterEntitySeeder {
  abstract seed(subject: RuntimeSubjectRef, blueprint: EncounterBlueprint): void;
}
