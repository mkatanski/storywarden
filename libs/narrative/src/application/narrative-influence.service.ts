import { Injectable } from '@nestjs/common';
import type { SessionContext, TurnMetadata } from '@storywarden/shared/domain';
import {
  EventLogRepository,
  ExplanationRepository,
  type AppendEventOptions,
  type OwnerAuditEntry
} from '@storywarden/audit';
import { TransactionRunner } from '@storywarden/core/database';
import { NarrativeInfluenceError } from '../domain/narrative-influence.error';
import type { PendingNarrativeInfluenceRow } from '../domain/pending-narrative-influence.types';
import { PendingNarrativeInfluenceRepository } from './ports/pending-narrative-influence.repository';

/** The turn whose pending influences `finalizePending` finalizes, and its GM response event. */
export type FinalizePendingNarrativeInfluencesInput = {
  turnId: string;
  policyVersionId: number;
  outcomeEventId: number;
};

/**
 * The narrative influences of each session. Recording an influence appends
 * `narrative_influence_recorded` and stores its owner-audit explanation. An influence recorded
 * before its turn has a GM response waits as a pending influence until the turn finalizes it,
 * startup drains it, or a failed turn discards it.
 */
@Injectable()
export class NarrativeInfluenceService {
  constructor(
    private readonly transaction: TransactionRunner,
    private readonly eventLog: EventLogRepository,
    private readonly explanations: ExplanationRepository,
    private readonly pending: PendingNarrativeInfluenceRepository
  ) {}

  /**
   * Appends `narrative_influence_recorded` to the session's event log, in the turn the influence
   * belongs to, and stores the owner-audit explanation for it. The turn must be in progress in an
   * open session, unless `options` settle a failed turn, as the drain's do.
   */
  persist(
    session: SessionContext,
    record: PendingNarrativeInfluenceRow,
    outcomeEventId: number,
    turn: TurnMetadata,
    options: Pick<AppendEventOptions, 'settlesFailedTurn'> = {}
  ): OwnerAuditEntry {
    const eventId = this.eventLog.append(
      session.sessionId,
      'narrative_influence_recorded',
      {
        explanationRef: record.explanationRef,
        decisionKind: 'narrative_influence',
        stateIds: record.stateIds,
        outcomeEventId,
        summary: record.summary
      },
      { visibility: record.visibility, turn, ...options }
    );

    return this.explanations.create({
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
  finalizePending(
    session: SessionContext,
    input: FinalizePendingNarrativeInfluencesInput
  ): OwnerAuditEntry[] {
    return this.transaction.run(() => {
      const finalized: OwnerAuditEntry[] = [];

      for (const record of this.pending.listByTurn(input.turnId)) {
        if (record.policyVersionId !== input.policyVersionId) {
          throw NarrativeInfluenceError.otherPolicyVersion(input.turnId, record.policyVersionId);
        }

        finalized.push(
          this.persist(session, record, input.outcomeEventId, {
            turnId: input.turnId,
            policyVersionId: input.policyVersionId
          })
        );
      }

      this.pending.deleteByTurn(input.turnId);

      return finalized;
    });
  }

  /**
   * Persists the pending influences of the session's turns that already have a GM response event,
   * and deletes them, in one transaction. The live session runs it once at startup, to recover
   * influences a crash left pending. Their turns have failed by then (abandoned, or failed after
   * their response), and the session may have ended, so each entry settles a failed turn.
   */
  drainPending(session: SessionContext): OwnerAuditEntry[] {
    return this.transaction.run(() => {
      const finalized: OwnerAuditEntry[] = [];
      const drainedTurnIds = new Set<string>();

      for (const record of this.pending.listFinalizableBySession(session.sessionId)) {
        finalized.push(
          this.persist(
            session,
            record,
            record.outcomeEventId,
            { turnId: record.turnId, policyVersionId: record.policyVersionId },
            { settlesFailedTurn: true }
          )
        );
        drainedTurnIds.add(record.turnId);
      }

      for (const turnId of drainedTurnIds) {
        this.pending.deleteByTurn(turnId);
      }

      return finalized;
    });
  }

  /** Deletes the turn's pending influences; a turn that failed before its GM response runs it. */
  discardPending(turnId: string): void {
    this.pending.deleteByTurn(turnId);
  }
}
