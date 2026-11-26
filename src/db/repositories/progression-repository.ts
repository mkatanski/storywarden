import { randomUUID } from 'node:crypto';
import {
  parseProgressionRecordDrafts,
  parseStoredProgressionRecord,
  type ProgressionRecord,
  type ProgressionRecordDraft
} from '../../cadence/progression-records.js';
import type { GameDb } from '../database.js';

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

export function createProgressionRepository(db: GameDb): ProgressionRepository {
  const appendBatchTx = db.transaction((input: AppendBatchInput): ProgressionRecord[] => {
    const records = parseProgressionRecordDrafts(input.records);
    const next = db
      .prepare(
        `SELECT COALESCE(MAX(sequence), 0) AS currentSequence
         FROM progression_records
         WHERE session_id = ?`
      )
      .get(input.sessionId) as { currentSequence: number };

    return records.map((record, index) => {
      const id = randomUUID();
      const sequence = next.currentSequence + index + 1;

      db.prepare(
        `INSERT INTO progression_records (
           id,
           session_id,
           sequence,
           scope_type,
           scope_id,
           kind,
           payload_json,
           origin_turn_id,
           origin_policy_version_id
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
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

      return {
        id,
        sessionId: input.sessionId,
        sequence,
        originTurnId: input.originTurnId,
        originPolicyVersionId: input.originPolicyVersionId,
        createdAt: '',
        ...record
      };
    });
  });

  return {
    appendBatch(input) {
      return appendBatchTx(input);
    },
    listBySession(sessionId: string) {
      const rows = db
        .prepare(
          `SELECT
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
        )
        .all(sessionId) as unknown[];

      return rows.map((row) => parseStoredProgressionRecord(row));
    }
  };
}
