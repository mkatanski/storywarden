/** An encounter combat started: the session that started it, and whether it is still going. */
export type StartedEncounter = { sessionId: string; status: 'active' | 'ended' };

/**
 * The encounters combat started, which an encounter entity may join: one of the session's that is
 * still going, or one no session has started yet. Encounters are combat state and combat imports
 * characters, so characters owns this port and combat's `CombatSessionEncounters` implements it.
 */
export abstract class SessionEncounters {
  /** The encounter started under this id, by whichever session; `null` when none was. */
  abstract find(encounterId: string): StartedEncounter | null;
}
