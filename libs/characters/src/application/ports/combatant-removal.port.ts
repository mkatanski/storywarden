import type { RuntimeSubjectRef, SessionContext } from '@storywarden/shared/domain';

/**
 * Removes a subject's combatants from an encounter, for an encounter entity that leaves it.
 * Combatants are combat state and combat imports characters, so characters owns this port and
 * combat's `CombatantRemover` implements it.
 */
export abstract class CombatantRemoval {
  /**
   * Removes the subject's combatants from the encounter of the call's session, as a change of the
   * turn in progress, and returns their ids. It writes inside the caller's transaction.
   */
  abstract removeSubjectCombatants(
    session: SessionContext,
    encounterId: string,
    subject: RuntimeSubjectRef
  ): string[];
}
