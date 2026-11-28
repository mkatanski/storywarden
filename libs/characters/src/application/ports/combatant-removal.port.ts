import type { RuntimeSubjectRef } from '@storywarden/shared/domain';

/**
 * Removes a subject's combatants from an encounter, for an encounter entity that leaves it.
 * Combatants are combat state and combat imports characters, so characters owns this port and
 * combat's `CombatantRemover` implements it.
 */
export abstract class CombatantRemoval {
  /** Removes the subject's combatants from the encounter and returns their ids. */
  abstract removeSubjectCombatants(encounterId: string, subject: RuntimeSubjectRef): string[];
}
