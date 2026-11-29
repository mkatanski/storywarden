import { CommandHandler, EventPublisher, type ICommandHandler } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { promiseTry } from '@storywarden/shared/util';
import type { SceneState } from '../../domain/scene.types';
import { SessionNotFoundError } from '../../domain/session-not-found.error';
import { SessionRepository } from '../ports/session.repository';
import { UpdateSceneCommand } from './update-scene.command';

/**
 * Has the session update its scene, saves the scene, logs `scene_updated` with the turn in progress
 * and publishes `SceneUpdatedEvent`.
 */
@CommandHandler(UpdateSceneCommand)
export class UpdateSceneHandler implements ICommandHandler<UpdateSceneCommand> {
  constructor(
    private readonly sessions: SessionRepository,
    private readonly eventLog: EventLogRepository,
    private readonly publisher: EventPublisher
  ) {}

  execute({ session: context, patch }: UpdateSceneCommand): Promise<SceneState> {
    return promiseTry(() => {
      const { sessionId } = context;
      const loaded = this.sessions.load(sessionId);

      if (!loaded) {
        throw new SessionNotFoundError(sessionId);
      }

      const session = this.publisher.mergeObjectContext(loaded);
      const scene = session.updateScene(patch);
      // Read once the update is valid, so a refused update never reads the turn context file, and
      // before the first write, so a turn that cannot be read fails the command with nothing saved.
      const turn = context.turn;

      this.sessions.setSceneState(sessionId, scene);
      this.eventLog.append(sessionId, 'scene_updated', scene, { visibility: 'public', turn });
      session.commit();

      return scene;
    });
  }
}
