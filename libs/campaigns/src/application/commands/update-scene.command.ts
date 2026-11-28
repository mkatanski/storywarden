import { Command } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { SceneState } from '../../domain/scene.types';

/**
 * Update the session's scene with the fields of `patch`, and log the new scene in the session's
 * event log, in the turn in progress when there is one.
 */
export class UpdateSceneCommand extends Command<SceneState> {
  constructor(
    readonly session: SessionContext,
    readonly patch: Partial<SceneState>
  ) {
    super();
  }
}
