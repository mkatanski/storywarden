import { Injectable } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import {
  DrizzleDatabase,
  encounterStates,
  selectExists,
  type DrizzleDb
} from '@storywarden/core/database';
import { SessionEncounters } from '../application/ports/session-encounters.port';

/**
 * What combat's `CombatSessionEncounters` answers, for specs of libraries that may not import
 * combat: the encounters in `encounter_states`, which a spec writes with `seedEncounter` (from
 * `@storywarden/core/testing`) or combat's commands write.
 */
@Injectable()
export class SeededSessionEncounters extends SessionEncounters {
  private readonly db: DrizzleDb;

  constructor(database: DrizzleDatabase) {
    super();
    this.db = database.db;
  }

  override includes(sessionId: string, encounterId: string): boolean {
    return selectExists(
      this.db
        .select({ found: sql`1` })
        .from(encounterStates)
        .where(
          and(
            eq(encounterStates.encounterId, encounterId),
            eq(encounterStates.sessionId, sessionId)
          )
        )
    );
  }
}
