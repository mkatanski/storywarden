import type { RuntimeSubjectRef, SessionContext, TurnMetadata } from '@storywarden/shared/domain';

/**
 * Removes a subject's combatants from every encounter of a session, for an encounter entity that
 * leaves it. Combatants are combat state and combat imports characters, so characters owns this
 * port and combat's `CombatantRemover` implements it.
 */
export abstract class CombatantRemoval {
  /**
   * Removes the subject's combatants from every encounter of the call's session, ended ones too,
   * as a change of the turn `turn`, inside the caller's transaction, and returns their ids,
   * encounter by encounter in the order the session started them. Combatant ids are unique only
   * within an encounter, so an id appears once for each encounter it left. `turn` is the caller's
   * one read of `session.turn` for the whole removal, so the change and the caller's own audit
   * entry name the same turn; the method never reads `session.turn` itself. Outside a turn (`turn`
   * undefined) it throws, and writes nothing, when the subject has a combatant to remove in any
   * encounter; with nothing to remove it returns no ids.
   */
  abstract removeSubjectCombatants(
    session: SessionContext,
    turn: TurnMetadata | undefined,
    subject: RuntimeSubjectRef
  ): string[];
}
