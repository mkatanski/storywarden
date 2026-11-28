import { CommandHandler, EventPublisher, type ICommandHandler } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { TransactionRunner } from '@storywarden/core/database';
import { promiseTry } from '@storywarden/shared/util';
import { NarrativeRefNotFoundError } from '../../domain/narrative-ref-not-found.error';
import type { NarrativeRefRow } from '../../domain/narrative-ref.types';
import { RegisteredNarrativeRef } from '../../domain/registered-narrative-ref';
import { NarrativeRefRepository } from '../ports/narrative-ref.repository';
import { appendNarrativeAudit } from './append-narrative-audit';
import { RegisterNarrativeRefCommand } from './register-narrative-ref.command';

/**
 * Registers the ref, or refreshes the registered one, saves it and logs it in one transaction,
 * then publishes `NarrativeRefRegisteredEvent`. A retired ref is not registered again.
 */
@CommandHandler(RegisterNarrativeRefCommand)
export class RegisterNarrativeRefHandler implements ICommandHandler<RegisterNarrativeRefCommand> {
  constructor(
    private readonly refs: NarrativeRefRepository,
    private readonly eventLog: EventLogRepository,
    private readonly transactions: TransactionRunner,
    private readonly publisher: EventPublisher
  ) {}

  execute({ session, request }: RegisterNarrativeRefCommand): Promise<NarrativeRefRow> {
    return promiseTry(() => {
      const { campaignId } = session;
      const { ref, row } = this.transactions.run(() => {
        const registered = this.refs.load(campaignId, request.refKind, request.refId);
        const changed = this.publisher.mergeObjectContext(
          registered ?? RegisteredNarrativeRef.register(campaignId, request)
        );

        if (registered) {
          changed.refresh(request);
        }

        this.refs.save(changed);

        const stored = this.refs.get(campaignId, request.refKind, request.refId);

        if (!stored) {
          throw new NarrativeRefNotFoundError(request.refKind, request.refId);
        }

        appendNarrativeAudit(this.eventLog, session, changed.getUncommittedEvents());

        return { ref: changed, row: stored };
      });

      ref.commit();
      return row;
    });
  }
}
