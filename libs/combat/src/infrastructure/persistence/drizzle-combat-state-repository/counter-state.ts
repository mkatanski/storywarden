import { and, eq, sql } from 'drizzle-orm';
import {
  progressionCounterState,
  runStatement,
  selectRow,
  selectRows,
  type DrizzleDb
} from '@storywarden/core/database';
import {
  counterRowSchema,
  type CounterKey,
  type CounterState
} from '../../../domain/read-models/combat-state.types';
import { inSessionScopes } from './session-scopes';

const counterRow = { label: 'cadence counter', row: counterRowSchema };

const COUNTER_COLUMNS = {
  scopeType: progressionCounterState.scopeType,
  scopeId: progressionCounterState.scopeId,
  counterKey: progressionCounterState.counterKey,
  value: progressionCounterState.value
};

/** Counter values (rounds and other steps) per scope. */
export class CounterStateTable {
  constructor(private readonly db: DrizzleDb) {}

  set(input: CounterState): void {
    runStatement(
      this.db
        .insert(progressionCounterState)
        .values({
          scopeType: input.scopeType,
          scopeId: input.scopeId,
          counterKey: input.counterKey,
          value: input.value
        })
        .onConflictDoUpdate({
          target: [
            progressionCounterState.scopeType,
            progressionCounterState.scopeId,
            progressionCounterState.counterKey
          ],
          set: { value: sql`excluded.value` }
        })
    );
  }

  get(input: CounterKey): CounterState | null {
    return (
      selectRow(
        this.db
          .select(COUNTER_COLUMNS)
          .from(progressionCounterState)
          .where(
            and(
              eq(progressionCounterState.scopeType, input.scopeType),
              eq(progressionCounterState.scopeId, input.scopeId),
              eq(progressionCounterState.counterKey, input.counterKey)
            )
          ),
        counterRow
      ) ?? null
    );
  }

  listBySession(sessionId: string): CounterState[] {
    return selectRows(
      this.db
        .select(COUNTER_COLUMNS)
        .from(progressionCounterState)
        .where(inSessionScopes(this.db, progressionCounterState, sessionId))
        .orderBy(
          progressionCounterState.scopeType,
          progressionCounterState.scopeId,
          progressionCounterState.counterKey
        ),
      counterRow
    );
  }
}
