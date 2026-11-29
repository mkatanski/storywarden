import { CommandHandler, EventBus, type ICommandHandler } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { CharacterScope } from '@storywarden/characters';
import { TransactionRunner } from '@storywarden/core/database';
import { promiseTry } from '@storywarden/shared/util';
import { CheckpointSavedEvent } from '../../domain/events/checkpoint-saved.event';
import { SessionNotFoundError } from '../../domain/session-not-found.error';
import { CheckpointRepository } from '../ports/checkpoint.repository';
import { SessionRepository } from '../ports/session.repository';
import { buildCheckpointSnapshot } from '../session-records';
import { SaveCheckpointCommand } from './save-checkpoint.command';

/**
 * Snapshots the session: the campaign's party, the session's recap, recent dialogue and scene.
 * Saves the snapshot under the label, in the session and its campaign, and records
 * `checkpoint_saved` with the turn in progress in one transaction, then publishes
 * `CheckpointSavedEvent`. A checkpoint is written once and never changes, so it is a record, not
 * an aggregate. The `save_checkpoint` tool and the live session's command save through it.
 */
@CommandHandler(SaveCheckpointCommand)
export class SaveCheckpointHandler implements ICommandHandler<SaveCheckpointCommand> {
  constructor(
    private readonly transactions: TransactionRunner,
    private readonly sessions: SessionRepository,
    private readonly checkpoints: CheckpointRepository,
    private readonly eventLog: EventLogRepository,
    private readonly characterScope: CharacterScope,
    private readonly eventBus: EventBus
  ) {}

  execute({ session: context, label }: SaveCheckpointCommand): Promise<string> {
    return promiseTry(() => {
      const { sessionId } = context;
      const checkpointId = this.transactions.run(() => {
        const session = this.sessions.load(sessionId);

        if (!session) {
          throw new SessionNotFoundError(sessionId);
        }

        const snapshot = buildCheckpointSnapshot({
          party: this.characterScope.listSummaries(context),
          recap: session.recap,
          scene: session.scene,
          sessionId,
          events: this.eventLog
        });
        const savedId = this.checkpoints.save({
          campaignId: context.campaignId,
          sessionId,
          label,
          snapshot
        });

        // The turn is read at the append: a refused checkpoint never reads the turn context file,
        // and a turn that cannot be read rolls the saved checkpoint back.
        this.eventLog.append(
          sessionId,
          'checkpoint_saved',
          { checkpointId: savedId, label },
          { visibility: 'public', turn: context.turn }
        );

        return savedId;
      });

      this.eventBus.publish(new CheckpointSavedEvent(sessionId, checkpointId, label));

      return checkpointId;
    });
  }
}
