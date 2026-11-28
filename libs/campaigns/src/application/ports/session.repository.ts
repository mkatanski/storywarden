import type { SceneState } from '../../domain/scene.types';
import type { Session } from '../../domain/session';
import type { SessionRecord, SessionStatus } from '../../domain/session.types';

/** What `SessionRepository.ensure` writes; a new session starts open with an empty recap. */
export type EnsureSessionInput = {
  id: string;
  campaignId: string;
  title: string;
  recap?: string;
  status?: SessionStatus;
};

/** The play sessions of every campaign, with each session's recap and scene state. */
export abstract class SessionRepository {
  /** Adds the session unless its id already exists, and returns the id. */
  abstract ensure(input: EnsureSessionInput): string;
  /**
   * Adds an open session under the input's id, or a new one, and returns the id; refuses while the
   * campaign has an open session.
   */
  abstract create(input: { id?: string; campaignId: string; title: string }): string;
  abstract get(id: string): SessionRecord | null;
  /** The session with its scene, or `null` when there is none. */
  abstract load(id: string): Session | null;
  /** Open sessions first, then newest first. */
  abstract listByCampaign(campaignId: string): SessionRecord[];
  abstract getLatestOpenByCampaign(campaignId: string): SessionRecord | null;
  /** Closes the session if it is open. */
  abstract close(id: string): void;
  abstract updateRecap(id: string, recap: string): void;
  abstract getSceneState(id: string): SceneState | null;
  abstract setSceneState(id: string, sceneState: SceneState): void;
}
