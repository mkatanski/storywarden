import { randomUUID } from 'node:crypto';
import { CommandHandler, EventBus, type ICommandHandler } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { TransactionRunner } from '@storywarden/core/database';
import { mostRestrictiveVisibility } from '@storywarden/shared/domain';
import { promiseTry } from '@storywarden/shared/util';
import { NarrativeInfluenceRecordedEvent } from '../../domain/events/narrative-influence-recorded.event';
import { NarrativeInfluenceError } from '../../domain/narrative-influence.error';
import type { RecordedNarrativeInfluence } from '../../domain/narrative-influence.types';
import { NarrativeStateNotFoundError } from '../../domain/narrative-state-not-found.error';
import { NarrativeInfluenceService } from '../narrative-influence.service';
import { NarrativeStateStore } from '../narrative-state-store';
import { PendingNarrativeInfluenceRepository } from '../ports/pending-narrative-influence.repository';
import { RecordNarrativeInfluenceCommand } from './record-narrative-influence.command';

/**
 * Records the influence in one transaction, with the most restrictive visibility of the states it
 * names, which must be the campaign's, then publishes `NarrativeInfluenceRecordedEvent`. With an
 * outcome event, which must be the session's, it persists the explanation at once; without one it
 * queues a pending influence, which the turn finalizes against its GM response.
 */
@CommandHandler(RecordNarrativeInfluenceCommand)
export class RecordNarrativeInfluenceHandler implements ICommandHandler<RecordNarrativeInfluenceCommand> {
  constructor(
    private readonly states: NarrativeStateStore,
    private readonly pending: PendingNarrativeInfluenceRepository,
    private readonly influences: NarrativeInfluenceService,
    private readonly eventLog: EventLogRepository,
    private readonly transactions: TransactionRunner,
    private readonly eventBus: EventBus
  ) {}

  execute({
    session,
    request
  }: RecordNarrativeInfluenceCommand): Promise<RecordedNarrativeInfluence> {
    return promiseTry(() => {
      const { stateIds, outcomeEventId, summary } = request;
      const influence = this.transactions.run((): RecordedNarrativeInfluence => {
        const metadata = session.turn;

        if (!metadata) {
          throw NarrativeInfluenceError.withoutTurn();
        }

        const visibility = mostRestrictiveVisibility(
          stateIds.map((stateId) => {
            const row = this.states.findAny(session, stateId);

            if (!row) {
              throw NarrativeStateNotFoundError.ofAnyType(stateId);
            }

            return row.visibility;
          })
        );
        const explanationRef = randomUUID();

        if (
          outcomeEventId !== undefined &&
          !this.eventLog.includes(session.sessionId, outcomeEventId)
        ) {
          throw NarrativeInfluenceError.outcomeNotFound(outcomeEventId);
        }

        if (outcomeEventId === undefined) {
          const pendingRecord = this.pending.enqueue({
            explanationRef,
            turnId: metadata.turnId,
            policyVersionId: metadata.policyVersionId,
            stateIds,
            visibility,
            summary
          });

          return { ...pendingRecord, eventId: null, outcomeEventId: null };
        }

        const explanation = this.influences.persist(
          session,
          {
            explanationRef,
            turnId: metadata.turnId,
            policyVersionId: metadata.policyVersionId,
            stateIds,
            visibility,
            decisionKind: 'narrative_influence',
            summary,
            createdAt: new Date().toISOString()
          },
          outcomeEventId,
          metadata
        );

        return { ...explanation, decisionKind: 'narrative_influence' };
      });

      this.eventBus.publish(new NarrativeInfluenceRecordedEvent(session.sessionId, influence));
      return influence;
    });
  }
}
