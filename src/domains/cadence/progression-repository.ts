import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  parseProgressionRecordDrafts,
  parseStoredProgressionRecord,
  type ProgressionRecord,
  type ProgressionRecordDraft
} from './progression-records.js';
import type { GameDb } from '#infra/db/database.js';
import { prepareRowQuery } from '#infra/db/row-query.js';

type AppendBatchInput = {
  sessionId: string;
  originTurnId: string;
  originPolicyVersionId: number;
  records: Array<ProgressionRecordDraft>;
};

// Payloads are checked against their record kind on append and again on read.
export type ProgressionRepository = {
  appendBatch(input: AppendBatchInput): ProgressionRecord[];
  listBySession(sessionId: string): ProgressionRecord[];
};

const currentSequenceRowSchema = z.object({ currentSequence: z.number().int() });
const insertedRecordRowSchema = z.object({ createdAt: z.string() });

export function createProgressionRepository(db: GameDb): ProgressionRepository {
  const selectCurrentSequence = prepareRowQuery(db, {
    label: 'progression sequence',
    row: currentSequenceRowSchema,
    sql: `SELECT COALESCE(MAX(sequence), 0) AS currentSequence
          FROM progression_records
          WHERE session_id = ?`
  });
  const insertRecord = prepareRowQuery(db, {
    label: 'inserted progression record',
    row: insertedRecordRowSchema,
    sql: `INSERT INTO progression_records (
            id,
            session_id,
            sequence,
            scope_type,
            scope_id,
            kind,
            payload_json,
            origin_turn_id,
            origin_policy_version_id
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
          RETURNING created_at AS createdAt`
  });
  // `parseStoredProgressionRecord` checks each row's columns and its payload against its kind.
  const selectBySession = prepareRowQuery(db, {
    label: 'progression record',
    row: z.unknown(),
    sql: `SELECT
            id,
            session_id AS sessionId,
            sequence,
            scope_type AS scopeType,
            scope_id AS scopeId,
            kind,
            payload_json AS payloadJson,
            origin_turn_id AS originTurnId,
            origin_policy_version_id AS originPolicyVersionId,
            created_at AS createdAt
          FROM progression_records
          WHERE session_id = ?
          ORDER BY sequence ASC`
  });
  const appendBatchTx = db.transaction((input: AppendBatchInput): ProgressionRecord[] => {
    const records = parseProgressionRecordDrafts(input.records);
    const currentSequence = selectCurrentSequence.get(input.sessionId)?.currentSequence ?? 0;

    return records.map((record, index) => {
      const id = randomUUID();
      const sequence = currentSequence + index + 1;
      // RETURNING hands back the row SQLite stored, so `createdAt` is its own timestamp.
      const inserted = insertRecord.get(
        id,
        input.sessionId,
        sequence,
        record.scopeType,
        record.scopeId,
        record.kind,
        JSON.stringify(record.payload),
        input.originTurnId,
        input.originPolicyVersionId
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
  });

  return {
    appendBatch(input) {
      return appendBatchTx(input);
    },
    listBySession(sessionId: string) {
      return selectBySession.all(sessionId).map((row) => parseStoredProgressionRecord(row));
    }
  };
}
