import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { promiseTry } from '@storywarden/shared/util';
import type { SceneState } from '../../domain/scene.types';
import { DEFAULT_SCENE_STATE } from '../../domain/value-objects/scene';
import { SessionRepository } from '../ports/session.repository';
import { GetSceneStateQuery } from './get-scene-state.query';

/** Reads the session's stored scene; a session without one is at the default scene. */
@QueryHandler(GetSceneStateQuery)
export class GetSceneStateHandler implements IQueryHandler<GetSceneStateQuery> {
  constructor(private readonly sessions: SessionRepository) {}

  execute({ session }: GetSceneStateQuery): Promise<SceneState> {
    return promiseTry(() => this.sessions.getSceneState(session.sessionId) ?? DEFAULT_SCENE_STATE);
  }
}
