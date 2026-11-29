import { CommandHandler, EventPublisher, type ICommandHandler } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { TransactionRunner } from '@storywarden/core/database';
import { promiseTry } from '@storywarden/shared/util';
import type { SceneState } from '../../domain/scene.types';
import { SessionNotFoundError } from '../../domain/session-not-found.error';
import { SessionRepository } from '../ports/session.repository';
import { UpdateSceneCommand } from './update-scene.command';

/**
 * Has the session update its scene, then saves the scene and logs `scene_updated` with the turn in
 * progress in one transaction, and publishes `SceneUpdatedEvent`.
 */
@CommandHandler(UpdateSceneCommand)
export class UpdateSceneHandler implements ICommandHandler<UpdateSceneCommand> {
  constructor(
    private readonly transactions: TransactionRunner,
    private readonly sessions: SessionRepository,
    private readonly eventLog: EventLogRepository,
    private readonly publisher: EventPublisher
  ) {}

  execute({ session: context, patch }: UpdateSceneCommand): Promise<SceneState> {
    return promiseTry(() => {
      const { sessionId } = context;
      const { session, scene } = this.transactions.run(() => {
        const loaded = this.sessions.load(sessionId);

        if (!loaded) {
          throw new SessionNotFoundError(sessionId);
        }

        const updating = this.publisher.mergeObjectContext(loaded);
        const updated = updating.updateScene(patch);

        this.sessions.setSceneState(sessionId, updated);
        // The turn is read at the append: a refused update never reads the turn context file, and
        // a turn that cannot be read rolls the saved scene back.
        this.eventLog.append(sessionId, 'scene_updated', updated, {
          visibility: 'public',
          turn: context.turn
        });

        return { session: updating, scene: updated };
      });

      session.commit();

      return scene;
    });
  }
}
