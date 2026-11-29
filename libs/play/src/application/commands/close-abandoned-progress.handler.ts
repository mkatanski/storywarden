import { CommandBus, CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { AbandonTurnsInProgressCommand, EventLogRepository } from '@storywarden/audit';
import { TransactionRunner } from '@storywarden/core/database';
import { DiscardNarrativeInfluencesCommand } from '@storywarden/narrative';
import type { SessionContext } from '@storywarden/shared/domain';
import {
  abandonedStepEntry,
  LIFECYCLE_STEP_KINDS,
  stepEntryKinds
} from '../../domain/abandoned-step';
import { LiveSessionRuntimes } from '../live-session/live-session-runtimes';
import { CloseAbandonedProgressCommand } from './close-abandoned-progress.command';

/**
 * Closes, when the session's first live session opens in the application context, what earlier
 * processes left in progress: audit abandons the session's turns in progress
 * (`AbandonTurnsInProgressCommand`); a turn that recorded no GM response then discards its pending
 * influences, while one that did keeps them for the drain that follows, as a completion that fails
 * after its response does. Then each step of the opening or wrap-up that the log leaves begun gets
 * its `_abandoned` entry, with visibility `owner_audit` and no turn, as the step's other entries
 * have none, in one transaction. A wrap-up closed that way leaves the session open.
 */
@CommandHandler(CloseAbandonedProgressCommand)
export class CloseAbandonedProgressHandler implements ICommandHandler<CloseAbandonedProgressCommand> {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly transactions: TransactionRunner,
    private readonly eventLog: EventLogRepository,
    private readonly runtimes: LiveSessionRuntimes
  ) {}

  execute({ session }: CloseAbandonedProgressCommand): Promise<void> {
    return this.runtimes.closeAbandonedProgressOnce(session.sessionId, () => this.close(session));
  }

  private async close(session: SessionContext): Promise<void> {
    const abandoned = await this.commandBus.execute(new AbandonTurnsInProgressCommand(session));

    for (const { id, gmResponseEventId } of abandoned) {
      if (gmResponseEventId === null) {
        await this.commandBus.execute(new DiscardNarrativeInfluencesCommand(session, id));
      }
    }

    this.closeAbandonedSteps(session.sessionId);
  }

  private closeAbandonedSteps(sessionId: string): void {
    this.transactions.run(() => {
      for (const kind of LIFECYCLE_STEP_KINDS) {
        const newest = this.eventLog.findLatest(sessionId, { kinds: stepEntryKinds(kind) });
        const entry = abandonedStepEntry(kind, newest);

        if (entry) {
          this.eventLog.append(sessionId, entry.kind, entry.payload, {
            visibility: 'owner_audit',
            turn: undefined
          });
        }
      }
    });
  }
}
