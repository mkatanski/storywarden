import { CommandHandler, EventPublisher, type ICommandHandler } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { TransactionRunner } from '@storywarden/core/database';
import { promiseTry } from '@storywarden/shared/util';
import { assertResolutionRequest } from '../../domain/narrative-state';
import { NarrativeStateNotFoundError } from '../../domain/narrative-state-not-found.error';
import type { NarrativeStateResolution } from '../../domain/narrative-state.types';
import { NarrativeStateStore } from '../narrative-state-store';
import { appendNarrativeAudit } from './append-narrative-audit';
import { ResolveNarrativeStateCommand } from './resolve-narrative-state.command';

/**
 * Resolves the state into a terminal status, saves it and logs the transition in one transaction,
 * then publishes `NarrativeStateResolvedEvent`. The reason and the terminal status are checked
 * before the state is looked up, and the replacement, when the request names one, must be a state
 * of the campaign.
 */
@CommandHandler(ResolveNarrativeStateCommand)
export class ResolveNarrativeStateHandler implements ICommandHandler<ResolveNarrativeStateCommand> {
  constructor(
    private readonly states: NarrativeStateStore,
    private readonly eventLog: EventLogRepository,
    private readonly transactions: TransactionRunner,
    private readonly publisher: EventPublisher
  ) {}

  execute({ session, request }: ResolveNarrativeStateCommand): Promise<NarrativeStateResolution> {
    return promiseTry(() => {
      const { stateType, stateId, terminalStatus, reasonCode, replacementStateId } = request;

      assertResolutionRequest(stateType, terminalStatus, reasonCode);

      const { state, resolution } = this.transactions.run(() => {
        const resolved = this.publisher.mergeObjectContext(
          this.states.load(session, stateType, stateId)
        );

        if (replacementStateId && !this.states.findAny(session, replacementStateId)) {
          throw NarrativeStateNotFoundError.replacement(replacementStateId);
        }

        const fromStatus = resolved.status;

        resolved.resolve(terminalStatus, reasonCode, replacementStateId);
        this.states.save(resolved);

        const row = this.states.row(session, stateType, stateId);

        appendNarrativeAudit(this.eventLog, session, resolved.getUncommittedEvents());

        return {
          state: resolved,
          resolution: {
            stateType,
            stateId,
            fromStatus,
            toStatus: terminalStatus,
            reasonCode,
            row,
            ...(replacementStateId ? { replacementStateId } : {})
          }
        };
      });

      state.commit();
      return resolution;
    });
  }
}
