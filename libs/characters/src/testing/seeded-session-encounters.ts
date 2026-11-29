import { Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import {
  DrizzleDatabase,
  encounterStates,
  selectRow,
  type DrizzleDb
} from '@storywarden/core/database';
import {
  SessionEncounters,
  type StartedEncounter
} from '../application/ports/session-encounters.port';

const startedEncounterRow = {
  label: 'started encounter',
  row: z.object({ sessionId: z.string(), status: z.enum(['active', 'ended']) })
};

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

  override find(encounterId: string): StartedEncounter | null {
    return (
      selectRow(
        this.db
          .select({ sessionId: encounterStates.sessionId, status: encounterStates.status })
          .from(encounterStates)
          .where(eq(encounterStates.encounterId, encounterId)),
        startedEncounterRow
      ) ?? null
    );
  }
}
