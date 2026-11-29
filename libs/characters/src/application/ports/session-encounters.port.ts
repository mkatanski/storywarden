/**
 * Which encounters each session has, which decides the session an encounter entity belongs to: an
 * entity is brought into an encounter, and an encounter belongs to the session that started it.
 * Encounters are combat state and combat imports characters, so characters owns this port and
 * combat's `CombatSessionEncounters` implements it.
 */
export abstract class SessionEncounters {
  /** Whether the session started an encounter under this id; an ended one counts. */
  abstract includes(sessionId: string, encounterId: string): boolean;
}
