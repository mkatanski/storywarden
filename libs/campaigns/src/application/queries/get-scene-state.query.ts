import { Query } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { SceneState } from '../../domain/scene.types';

/** The scene the session is at: its stored scene, or the default one. */
export class GetSceneStateQuery extends Query<SceneState> {
  constructor(readonly session: SessionContext) {
    super();
  }
}
