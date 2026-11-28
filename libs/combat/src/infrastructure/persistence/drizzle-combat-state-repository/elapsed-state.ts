import { and, eq, sql } from 'drizzle-orm';
import {
  progressionElapsedState,
  runStatement,
  selectRow,
  selectRows,
  type DrizzleDb
} from '@storywarden/core/database';
import {
  elapsedRowSchema,
  type ElapsedIncrement,
  type ElapsedKey,
  type ElapsedState
} from '../../../domain/read-models/combat-state.types';
import { inSessionScopes } from './session-scopes';

const elapsedRow = { label: 'elapsed time', row: elapsedRowSchema };

const ELAPSED_COLUMNS = {
  scopeType: progressionElapsedState.scopeType,
  scopeId: progressionElapsedState.scopeId,
  unit: progressionElapsedState.unit,
  totalAmount: progressionElapsedState.totalAmount
};

/** Elapsed-time totals per scope and unit. */
export class ElapsedStateTable {
  constructor(private readonly db: DrizzleDb) {}

  add(input: ElapsedIncrement): void {
    runStatement(
      this.db
        .insert(progressionElapsedState)
        .values({
          scopeType: input.scopeType,
          scopeId: input.scopeId,
          unit: input.unit,
          totalAmount: input.amount
        })
        .onConflictDoUpdate({
          target: [
            progressionElapsedState.scopeType,
            progressionElapsedState.scopeId,
            progressionElapsedState.unit
          ],
          set: {
            totalAmount: sql`${progressionElapsedState.totalAmount} + excluded.total_amount`
          }
        })
    );
  }

  get(input: ElapsedKey): ElapsedState | null {
    return (
      selectRow(
        this.db
          .select(ELAPSED_COLUMNS)
          .from(progressionElapsedState)
          .where(
            and(
              eq(progressionElapsedState.scopeType, input.scopeType),
              eq(progressionElapsedState.scopeId, input.scopeId),
              eq(progressionElapsedState.unit, input.unit)
            )
          ),
        elapsedRow
      ) ?? null
    );
  }

  listBySession(sessionId: string): ElapsedState[] {
    return selectRows(
      this.db
        .select(ELAPSED_COLUMNS)
        .from(progressionElapsedState)
        .where(inSessionScopes(this.db, progressionElapsedState, sessionId))
        .orderBy(
          progressionElapsedState.scopeType,
          progressionElapsedState.scopeId,
          progressionElapsedState.unit
        ),
      elapsedRow
    );
  }
}
