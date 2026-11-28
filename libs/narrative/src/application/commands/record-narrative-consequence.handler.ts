import { randomUUID } from 'node:crypto';
import { CommandHandler, EventPublisher, type ICommandHandler } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { TransactionRunner } from '@storywarden/core/database';
import { promiseTry } from '@storywarden/shared/util';
import { NarrativeConsequence } from '../../domain/narrative-consequence';
import type { NarrativeConsequenceRow } from '../../domain/narrative-consequence.types';
import { NarrativeStateNotFoundError } from '../../domain/narrative-state-not-found.error';
import { NarrativeKindCatalogs } from '../narrative-kind-catalogs';
import { NarrativeRefResolver } from '../narrative-ref-resolver';
import { NarrativeConsequenceRepository } from '../ports/narrative-consequence.repository';
import { appendNarrativeAudit } from './append-narrative-audit';
import { RecordNarrativeConsequenceCommand } from './record-narrative-consequence.command';

/**
 * Records a new consequence, checked against its kind, saves it and logs it in one transaction,
 * then publishes `NarrativeConsequenceRecordedEvent`.
 */
@CommandHandler(RecordNarrativeConsequenceCommand)
export class RecordNarrativeConsequenceHandler implements ICommandHandler<RecordNarrativeConsequenceCommand> {
  constructor(
    private readonly resolver: NarrativeRefResolver,
    private readonly kinds: NarrativeKindCatalogs,
    private readonly consequences: NarrativeConsequenceRepository,
    private readonly eventLog: EventLogRepository,
    private readonly transactions: TransactionRunner,
    private readonly publisher: EventPublisher
  ) {}

  execute({
    session,
    request
  }: RecordNarrativeConsequenceCommand): Promise<NarrativeConsequenceRow> {
    return promiseTry(() => {
      const { consequence, row } = this.transactions.run(() => {
        const subject = this.resolver.resolve(session, request.subject);
        const target = this.resolver.resolve(session, request.target);
        const kind = this.kinds.get(session.system).consequence(request.kind);
        const recorded = this.publisher.mergeObjectContext(
          NarrativeConsequence.record(randomUUID(), session.campaignId, kind, {
            ...request,
            subject,
            target
          })
        );

        this.consequences.add(recorded);

        const saved = this.consequences.get(recorded.id);

        if (!saved) {
          throw NarrativeStateNotFoundError.of('consequence', recorded.id);
        }

        appendNarrativeAudit(this.eventLog, session, recorded.getUncommittedEvents());

        return { consequence: recorded, row: saved };
      });

      consequence.commit();
      return row;
    });
  }
}
