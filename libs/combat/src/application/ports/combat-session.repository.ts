import type { TurnMetadata } from '@storywarden/shared/domain';
import type { CombatSession } from '../../domain/combat-session';
import type { ProgressionRecord } from '../../domain/progression-record.types';

/**
 * The combat of every session, event-sourced: the progression records are its events, and the
 * projected combat state is the read model, kept in step with them as each change is saved.
 */
export abstract class CombatSessionRepository {
  /**
   * The session's combat, replayed from its progression records, and without the combatants
   * the projected state no longer holds, which characters removes with their encounter entity.
   */
  abstract load(sessionId: string): CombatSession;
  /**
   * Appends the session's uncommitted events as progression records of the turn `origin`,
   * numbered after its version, and updates the projected state they change, in one transaction.
   * It returns the records as stored. Throws `StaleCombatSessionError`, and stores nothing, when
   * another change of the session was saved after this one loaded it.
   */
  abstract save(session: CombatSession, origin: TurnMetadata): ProgressionRecord[];
}
