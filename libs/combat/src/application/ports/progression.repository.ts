import type {
  ProgressionRecord,
  ProgressionRecordDraft
} from '../../domain/progression-record.types';

export type AppendBatchInput = {
  sessionId: string;
  /** The session's last sequence number the records follow: the version they were decided on. */
  afterSequence: number;
  originTurnId: string;
  originPolicyVersionId: number;
  records: Array<ProgressionRecordDraft>;
};

/**
 * The ordered progression records of every session, the event store of combat. Payloads are
 * checked against their record kind on append and again on read.
 */
export abstract class ProgressionRepository {
  /**
   * Appends the records in one transaction, numbered from `afterSequence + 1`. Throws
   * `StaleCombatSessionError`, and appends nothing, when the session's last sequence is no longer
   * `afterSequence`.
   */
  abstract appendBatch(input: AppendBatchInput): ProgressionRecord[];
  /** In sequence order. */
  abstract listBySession(sessionId: string): ProgressionRecord[];
}
