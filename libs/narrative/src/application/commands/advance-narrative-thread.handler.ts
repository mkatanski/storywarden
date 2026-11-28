import { randomUUID } from 'node:crypto';
import { CommandHandler, EventPublisher, type ICommandHandler } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { TransactionRunner } from '@storywarden/core/database';
import type { SessionContext } from '@storywarden/shared/domain';
import { promiseTry } from '@storywarden/shared/util';
import { NarrativeStateNotFoundError } from '../../domain/narrative-state-not-found.error';
import type { NarrativeThreadInput } from '../../domain/narrative-state.types';
import { NarrativeThread, type NarrativeThreadChange } from '../../domain/narrative-thread';
import type { NarrativeThreadRow } from '../../domain/narrative-thread.types';
import { NarrativeKindCatalogs } from '../narrative-kind-catalogs';
import { NarrativeRefResolver } from '../narrative-ref-resolver';
import { NarrativeThreadRepository } from '../ports/narrative-thread.repository';
import { AdvanceNarrativeThreadCommand } from './advance-narrative-thread.command';
import { appendNarrativeAudit } from './append-narrative-audit';

/**
 * Advances the thread the request names, or opens a thread checked against its kind, saves it and
 * logs it in one transaction, then publishes `NarrativeThreadChangedEvent`. A thread's kind is
 * checked when it opens, not when it advances.
 */
@CommandHandler(AdvanceNarrativeThreadCommand)
export class AdvanceNarrativeThreadHandler implements ICommandHandler<AdvanceNarrativeThreadCommand> {
  constructor(
    private readonly resolver: NarrativeRefResolver,
    private readonly kinds: NarrativeKindCatalogs,
    private readonly threads: NarrativeThreadRepository,
    private readonly eventLog: EventLogRepository,
    private readonly transactions: TransactionRunner,
    private readonly publisher: EventPublisher
  ) {}

  execute({ session, request }: AdvanceNarrativeThreadCommand): Promise<NarrativeThreadRow> {
    return promiseTry(() => {
      const { thread, row } = this.transactions.run(() => {
        const change: NarrativeThreadChange = {
          ...request,
          subject: this.resolver.resolve(session, request.subject),
          target: this.resolver.resolve(session, request.target)
        };
        const changed = this.publisher.mergeObjectContext(
          this.advancedOrOpened(session, request, change)
        );

        if (request.threadId) {
          this.threads.save(changed);
        } else {
          this.threads.add(changed);
        }

        const saved = this.threads.get(changed.id);

        if (!saved) {
          throw NarrativeStateNotFoundError.of('thread', changed.id);
        }

        appendNarrativeAudit(this.eventLog, session, changed.getUncommittedEvents());

        return { thread: changed, row: saved };
      });

      thread.commit();
      return row;
    });
  }

  private advancedOrOpened(
    session: SessionContext,
    request: NarrativeThreadInput,
    change: NarrativeThreadChange
  ): NarrativeThread {
    if (!request.threadId) {
      const kind = this.kinds.get(session.system).thread(request.kind);

      return NarrativeThread.open(randomUUID(), session.campaignId, kind, change);
    }

    const stored = this.threads.load(request.threadId);

    if (stored?.campaignId !== session.campaignId) {
      throw NarrativeStateNotFoundError.of('thread', request.threadId);
    }

    stored.advance(change);
    return stored;
  }
}
