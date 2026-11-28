import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import {
  GameDatabase,
  runInTransaction,
  type GameDb,
  prepareRowQuery,
  type RowQuery
} from '@storywarden/core/database';
import {
  ProgressionRepository,
  type AppendBatchInput
} from '../../application/ports/progression.repository';
import {
  parseProgressionRecordDrafts,
  parseStoredProgressionRecord,
  type ProgressionRecord
} from '../../domain/progression-record.types';

const currentSequenceRowSchema = z.object({ currentSequence: z.number().int() });
const insertedRecordRowSchema = z.object({ createdAt: z.string() });

type CurrentSequenceRow = z.infer<typeof currentSequenceRowSchema>;
type InsertedRecordRow = z.infer<typeof insertedRecordRowSchema>;

/** The progression records in SQLite, numbered per session. */
@Injectable()
export class SqliteProgressionRepository extends ProgressionRepository {
  private readonly selectCurrentSequence: RowQuery<CurrentSequenceRow>;
  private readonly insertRecord: RowQuery<InsertedRecordRow>;
  private readonly selectBySession: RowQuery<unknown>;
  private readonly db: GameDb;

  constructor(database: GameDatabase) {
    super();
    this.db = database.connection;
    this.selectCurrentSequence = prepareRowQuery(this.db, {
      label: 'progression sequence',
      row: currentSequenceRowSchema,
      sql: `SELECT COALESCE(MAX(sequence), 0) AS currentSequence
          FROM progression_records
          WHERE session_id = ?`
    });
    this.insertRecord = prepareRowQuery(this.db, {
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
    this.selectBySession = prepareRowQuery(this.db, {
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
  }

  override appendBatch(input: AppendBatchInput): ProgressionRecord[] {
    return runInTransaction(this.db, () => this.insertBatch(input));
  }

  override listBySession(sessionId: string): ProgressionRecord[] {
    return this.selectBySession.all(sessionId).map((row) => parseStoredProgressionRecord(row));
  }

  private insertBatch(input: AppendBatchInput): ProgressionRecord[] {
    const records = parseProgressionRecordDrafts(input.records);
    const currentSequence = this.selectCurrentSequence.get(input.sessionId)?.currentSequence ?? 0;

    return records.map((record, index) => {
      const id = randomUUID();
      const sequence = currentSequence + index + 1;
      // RETURNING hands back the row SQLite stored, so `createdAt` is its own timestamp.
      const inserted = this.insertRecord.get(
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
  }
}
