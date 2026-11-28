import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { asc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  DrizzleDatabase,
  progressionRecords,
  runInTransaction,
  selectRow,
  selectRows,
  type DrizzleDb
} from '@storywarden/core/database';
import {
  ProgressionRepository,
  type AppendBatchInput
} from '../../application/ports/progression.repository';
import { StaleCombatSessionError } from '../../domain/stale-combat-session.error';
import {
  parseProgressionRecordDrafts,
  parseStoredProgressionRecord,
  type ProgressionRecord
} from '../../domain/progression-record.types';

const currentSequenceRow = {
  label: 'progression sequence',
  row: z.object({ currentSequence: z.number().int() })
};

const insertedRecordRow = {
  label: 'inserted progression record',
  row: z.object({ createdAt: z.string() })
};

// `parseStoredProgressionRecord` checks each row's columns and its payload against its kind.
const storedRecordRow = { label: 'progression record', row: z.unknown() };

/**
 * The progression records, numbered per session, on the Drizzle client `DatabaseModule` provides.
 * A batch must follow the session's last record, so a change decided on an older version of the
 * session is refused; the unique `(session_id, sequence)` index holds the same rule in the table.
 */
@Injectable()
export class DrizzleProgressionRepository extends ProgressionRepository {
  private readonly db: DrizzleDb;

  constructor(database: DrizzleDatabase) {
    super();
    this.db = database.db;
  }

  override appendBatch(input: AppendBatchInput): ProgressionRecord[] {
    return runInTransaction(this.db, () => this.insertBatch(input));
  }

  override listBySession(sessionId: string): ProgressionRecord[] {
    return selectRows(
      this.db
        .select({
          id: progressionRecords.id,
          sessionId: progressionRecords.sessionId,
          sequence: progressionRecords.sequence,
          scopeType: progressionRecords.scopeType,
          scopeId: progressionRecords.scopeId,
          kind: progressionRecords.kind,
          payloadJson: progressionRecords.payloadJson,
          originTurnId: progressionRecords.originTurnId,
          originPolicyVersionId: progressionRecords.originPolicyVersionId,
          createdAt: progressionRecords.createdAt
        })
        .from(progressionRecords)
        .where(eq(progressionRecords.sessionId, sessionId))
        .orderBy(asc(progressionRecords.sequence)),
      storedRecordRow
    ).map((row) => parseStoredProgressionRecord(row));
  }

  private insertBatch(input: AppendBatchInput): ProgressionRecord[] {
    const records = parseProgressionRecordDrafts(input.records);
    // The aggregate always returns one row. A raw `sql` field comes back as a bigint, so it is
    // mapped to a number.
    const currentSequence =
      selectRow(
        this.db
          .select({
            currentSequence: sql`COALESCE(MAX(${progressionRecords.sequence}), 0)`.mapWith(Number)
          })
          .from(progressionRecords)
          .where(eq(progressionRecords.sessionId, input.sessionId)),
        currentSequenceRow
      )?.currentSequence ?? 0;

    if (currentSequence !== input.afterSequence) {
      throw new StaleCombatSessionError(input.sessionId, input.afterSequence, currentSequence);
    }

    return records.map((record, index) => {
      const id = randomUUID();
      const sequence = input.afterSequence + index + 1;
      // RETURNING hands back the row SQLite stored, so `createdAt` is its own timestamp.
      const inserted = selectRow(
        this.db
          .insert(progressionRecords)
          .values({
            id,
            sessionId: input.sessionId,
            sequence,
            scopeType: record.scopeType,
            scopeId: record.scopeId,
            kind: record.kind,
            payloadJson: JSON.stringify(record.payload),
            originTurnId: input.originTurnId,
            originPolicyVersionId: input.originPolicyVersionId
          })
          .returning({ createdAt: progressionRecords.createdAt }),
        insertedRecordRow
      );

      if (!inserted) {
        throw new Error(`Progression record ${id} was not stored`);
      }

      return {
        id,
        sessionId: input.sessionId,
        sequence,
        originTurnId: input.originTurnId,
        originPolicyVersionId: input.originPolicyVersionId,
        createdAt: inserted.createdAt,
        ...record
      };
    });
  }
}
