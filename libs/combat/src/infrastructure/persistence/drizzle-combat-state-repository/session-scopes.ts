import { and, eq, inArray, or, type SQL } from 'drizzle-orm';
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core';
import {
  encounterCombatantStates,
  encounterStates,
  runtimeCharacters,
  sessions,
  type DrizzleDb
} from '@storywarden/core/database';

/** The scope columns of a table that keeps one row per scope. */
type ScopeColumns = { scopeType: SQLiteColumn; scopeId: SQLiteColumn };

/**
 * The condition that a row's scope belongs to the session: the session itself, its encounters,
 * the combatants of those encounters, and the characters of the session's campaign. Reading
 * `encounter_states`, `encounter_combatant_states`, `runtime_characters` and `sessions` only
 * resolves the scope ids.
 */
export function inSessionScopes(
  db: DrizzleDb,
  scope: ScopeColumns,
  sessionId: string
): SQL | undefined {
  const sessionEncounterIds = () =>
    db
      .select({ encounterId: encounterStates.encounterId })
      .from(encounterStates)
      .where(eq(encounterStates.sessionId, sessionId));

  return or(
    and(eq(scope.scopeType, 'session'), eq(scope.scopeId, sessionId)),
    and(eq(scope.scopeType, 'encounter'), inArray(scope.scopeId, sessionEncounterIds())),
    and(
      eq(scope.scopeType, 'combatant'),
      inArray(
        scope.scopeId,
        db
          .select({ combatantId: encounterCombatantStates.combatantId })
          .from(encounterCombatantStates)
          .where(inArray(encounterCombatantStates.encounterId, sessionEncounterIds()))
      )
    ),
    and(
      eq(scope.scopeType, 'character'),
      inArray(
        scope.scopeId,
        db
          .select({ id: runtimeCharacters.id })
          .from(runtimeCharacters)
          .where(
            eq(
              runtimeCharacters.campaignId,
              db
                .select({ campaignId: sessions.campaignId })
                .from(sessions)
                .where(eq(sessions.id, sessionId))
            )
          )
      )
    )
  );
}
