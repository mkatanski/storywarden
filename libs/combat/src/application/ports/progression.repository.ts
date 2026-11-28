import type {
  ProgressionRecord,
  ProgressionRecordDraft
} from '../../domain/progression-record.types';

export type AppendBatchInput = {
  sessionId: string;
  originTurnId: string;
  originPolicyVersionId: number;
  records: Array<ProgressionRecordDraft>;
};

/**
 * The ordered progression records of every session. Payloads are checked against their record
 * kind on append and again on read.
 */
export abstract class ProgressionRepository {
  /** Appends the records in one transaction, numbered after the session's last sequence. */
  abstract appendBatch(input: AppendBatchInput): ProgressionRecord[];
  /** In sequence order. */
  abstract listBySession(sessionId: string): ProgressionRecord[];
}
