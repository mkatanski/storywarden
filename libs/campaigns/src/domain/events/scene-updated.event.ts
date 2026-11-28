import type { SceneState } from '../scene.types';

/** A session's scene changed, or a session without a stored scene settled at the default one. */
export class SceneUpdatedEvent {
  constructor(
    readonly sessionId: string,
    readonly scene: SceneState
  ) {}
}
