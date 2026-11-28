import { CommandHandler, EventPublisher, type ICommandHandler } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { TransactionRunner } from '@storywarden/core/database';
import { promiseTry } from '@storywarden/shared/util';
import type { NarrativeStateRow } from '../../domain/narrative-state.types';
import { NarrativeStateStore } from '../narrative-state-store';
import { appendNarrativeAudit } from './append-narrative-audit';
import { PromoteNarrativeStateCommand } from './promote-narrative-state.command';

/**
 * Promotes the state, saves it and logs it in one transaction, then publishes
 * `NarrativeStatePromotedEvent`.
 */
@CommandHandler(PromoteNarrativeStateCommand)
export class PromoteNarrativeStateHandler implements ICommandHandler<PromoteNarrativeStateCommand> {
  constructor(
    private readonly states: NarrativeStateStore,
    private readonly eventLog: EventLogRepository,
    private readonly transactions: TransactionRunner,
    private readonly publisher: EventPublisher
  ) {}

  execute({ session, request }: PromoteNarrativeStateCommand): Promise<NarrativeStateRow> {
    return promiseTry(() => {
      const { stateType, stateId } = request;
      const { state, row } = this.transactions.run(() => {
        const promoted = this.publisher.mergeObjectContext(
          this.states.load(session, stateType, stateId)
        );

        promoted.promote(request.promotion);
        this.states.save(promoted);

        const saved = this.states.row(session, stateType, stateId);

        appendNarrativeAudit(this.eventLog, session, promoted.getUncommittedEvents());

        return { state: promoted, row: saved };
      });

      state.commit();
      return row;
    });
  }
}
