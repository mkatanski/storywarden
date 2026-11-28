import type {
  EventLogRepository,
  EventMetadata,
  ExplanationRepository,
  OwnerAuditEntry
} from '@storywarden/audit';
import type { TransactionRunner } from '@storywarden/core/database';
import type {
  PendingNarrativeInfluenceRepository,
  PendingNarrativeInfluenceRow
} from '../infrastructure/persistence/sqlite-pending-narrative-influence.repository';

/** What the narrative influence service needs: its session, the runner, and where it writes. */
export type NarrativeInfluenceServiceDeps = {
  sessionId: string;
  transaction: TransactionRunner;
  eventLog: Pick<EventLogRepository, 'append'>;
  explanations: Pick<ExplanationRepository, 'create'>;
  pending: Pick<
    PendingNarrativeInfluenceRepository,
    'listByTurn' | 'listFinalizableBySession' | 'deleteByTurn'
  >;
};

/** The turn whose pending influences `finalizePending` finalizes, and its GM response event. */
export type FinalizePendingNarrativeInfluencesInput = {
  turnId: string;
  policyVersionId: number;
  outcomeEventId: number;
};

/**
 * The narrative influences of one session. Recording an influence appends
 * `narrative_influence_recorded` and stores its owner-audit explanation. An influence recorded
 * before its turn has a GM response waits as a pending influence until the turn finalizes it,
 * startup drains it, or a failed turn discards it.
 */
export class NarrativeInfluenceService {
  constructor(private readonly deps: NarrativeInfluenceServiceDeps) {}

  /** Appends `narrative_influence_recorded` and stores the owner-audit explanation for it. */
  persist(
    record: PendingNarrativeInfluenceRow,
    outcomeEventId: number,
    metadata: Required<EventMetadata>
  ): OwnerAuditEntry {
    const eventId = this.deps.eventLog.append(
      this.deps.sessionId,
      'narrative_influence_recorded',
      {
        explanationRef: record.explanationRef,
        decisionKind: 'narrative_influence',
        stateIds: record.stateIds,
        outcomeEventId,
        summary: record.summary
      },
      record.visibility,
      metadata
    );

    return this.deps.explanations.create({
      explanationRef: record.explanationRef,
      eventId,
      turnId: record.turnId,
      policyVersionId: record.policyVersionId,
      stateIds: record.stateIds,
      visibility: 'owner_audit',
      decisionKind: 'narrative_influence',
      summary: record.summary,
      outcomeEventId
    });
  }

  /**
   * Persists the turn's pending influences against its GM response event and deletes them, in one
   * transaction. Refuses influences recorded under another policy version.
   */
  finalizePending(input: FinalizePendingNarrativeInfluencesInput): OwnerAuditEntry[] {
    return this.deps.transaction.run(() => {
      const finalized: OwnerAuditEntry[] = [];

      for (const record of this.deps.pending.listByTurn(input.turnId)) {
        if (record.policyVersionId !== input.policyVersionId) {
          throw new Error(
            `Cannot finalize pending narrative influence for turn ${input.turnId} from policy version ${String(record.policyVersionId)}`
          );
        }

        finalized.push(
          this.persist(record, input.outcomeEventId, {
            turnId: input.turnId,
            policyVersionId: input.policyVersionId
          })
        );
      }

      this.deps.pending.deleteByTurn(input.turnId);

      return finalized;
    });
  }

  /**
   * Persists the pending influences of the session's turns that already have a GM response event,
   * and deletes them, in one transaction. The live session runs it once at startup, to recover
   * influences a crash left pending.
   */
  drainPending(): OwnerAuditEntry[] {
    return this.deps.transaction.run(() => {
      const finalized: OwnerAuditEntry[] = [];
      const drainedTurnIds = new Set<string>();

      for (const record of this.deps.pending.listFinalizableBySession(this.deps.sessionId)) {
        finalized.push(
          this.persist(record, record.outcomeEventId, {
            turnId: record.turnId,
            policyVersionId: record.policyVersionId
          })
        );
        drainedTurnIds.add(record.turnId);
      }

      for (const turnId of drainedTurnIds) {
        this.deps.pending.deleteByTurn(turnId);
      }

      return finalized;
    });
  }

  /** Deletes the turn's pending influences; a turn that failed before its GM response runs it. */
  discardPending(turnId: string): void {
    this.deps.pending.deleteByTurn(turnId);
  }
}
