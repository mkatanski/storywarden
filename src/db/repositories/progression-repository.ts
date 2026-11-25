import { randomUUID } from 'node:crypto';
import type {
  ProgressionRecord,
  ProgressionRecordKind,
  ProgressionScopeType
} from '../../cadence/types.js';
import type { GameDb } from '../database.js';

export type ProgressionRepository = {
  appendBatch(input: {
    sessionId: string;
    originTurnId: string;
    originPolicyVersionId: number;
    records: Array<{
      scopeType: ProgressionScopeType;
      scopeId: string;
      kind: ProgressionRecordKind;
      payload: Record<string, unknown>;
    }>;
  }): ProgressionRecord[];
  listBySession(sessionId: string): ProgressionRecord[];
};

export function createProgressionRepository(db: GameDb): ProgressionRepository {
  const appendBatchTx = db.transaction(
    (input: {
      sessionId: string;
      originTurnId: string;
      originPolicyVersionId: number;
      records: Array<{
        scopeType: ProgressionScopeType;
        scopeId: string;
        kind: ProgressionRecordKind;
        payload: Record<string, unknown>;
      }>;
    }) => {
      const next = db
        .prepare(
          `SELECT COALESCE(MAX(sequence), 0) AS currentSequence
         FROM progression_records
         WHERE session_id = ?`
        )
        .get(input.sessionId) as { currentSequence: number };

      return input.records.map((record, index) => {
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
          scopeType: record.scopeType,
          scopeId: record.scopeId,
          kind: record.kind,
          payload: record.payload,
          originTurnId: input.originTurnId,
          originPolicyVersionId: input.originPolicyVersionId,
          createdAt: ''
        } satisfies ProgressionRecord;
      });
    }
  );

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
        .all(sessionId) as Array<{
        id: string;
        sessionId: string;
        sequence: number;
        scopeType: ProgressionScopeType;
        scopeId: string;
        kind: ProgressionRecordKind;
        payloadJson: string;
        originTurnId: string;
        originPolicyVersionId: number;
        createdAt: string;
      }>;

      return rows.map((row) => ({
        ...row,
        payload: JSON.parse(row.payloadJson) as Record<string, unknown>
      }));
    }
  };
}
