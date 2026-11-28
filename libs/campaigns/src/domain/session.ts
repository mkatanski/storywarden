import { AggregateRoot } from '@storywarden/shared/domain';
import { RecapUpdatedEvent } from './events/recap-updated.event';
import { SceneUpdatedEvent } from './events/scene-updated.event';
import { SessionEndedEvent } from './events/session-ended.event';
import { SessionStartedEvent } from './events/session-started.event';
import type { SceneState } from './scene.types';
import type { SessionRecord, SessionStatus } from './session.types';
import { Recap } from './value-objects/recap';
import { Scene } from './value-objects/scene';

/** What a new session is started with. */
export type NewSession = {
  id: string;
  campaignId: string;
  title: string;
  /**
   * The campaign's session before this one, whose recap and scene this one picks up; none for the
   * campaign's first session.
   */
  previous?: Session;
};

type SessionEvent = SessionStartedEvent | SceneUpdatedEvent | RecapUpdatedEvent | SessionEndedEvent;

/**
 * A play session of a campaign: open while it is played and closed once it ends, with the recap of
 * what happened so far and the scene the party is in. A session ends once: ending a closed session
 * changes nothing. A session without a stored scene is at the default scene.
 */
export class Session extends AggregateRoot<SessionEvent> {
  private lifecycle: SessionStatus;
  private currentRecap: Recap;
  private storedScene: Scene | null;

  private constructor(
    id: string,
    readonly campaignId: string,
    readonly title: string,
    recap: string,
    status: SessionStatus,
    scene: Scene | null
  ) {
    super(id);
    this.lifecycle = status;
    this.currentRecap = Recap.of(recap);
    this.storedScene = scene;
  }

  /** The title of a campaign's session number `sessionNumber`, counting from 1. */
  static numberedTitle(sessionNumber: number): string {
    return `Session ${String(sessionNumber)}`;
  }

  /** A new open session, which carries over the recap and the scene of the previous one. */
  static start(input: NewSession): Session {
    const { previous } = input;
    const session = new Session(
      input.id,
      input.campaignId,
      input.title,
      previous?.recap ?? '',
      'open',
      previous?.storedScene ?? null
    );

    session.apply(new SessionStartedEvent(input.id, input.campaignId, input.title));

    return session;
  }

  /** A session as it was stored, with its scene if it has one. */
  static restore(record: SessionRecord, scene: SceneState | null): Session {
    return new Session(
      record.id,
      record.campaignId,
      record.title,
      record.recap,
      record.status,
      scene && Scene.of(scene)
    );
  }

  get status(): SessionStatus {
    return this.lifecycle;
  }

  /** What was said lately in the session, as its recap holds it. */
  get recap(): string {
    return this.currentRecap.text;
  }

  /** The scene the session is at: the stored one, or the default scene without one. */
  get scene(): SceneState {
    return (this.storedScene ?? Scene.default()).toData();
  }

  /** Whether the session has a scene of its own, rather than the default one. */
  get hasStoredScene(): boolean {
    return this.storedScene !== null;
  }

  /**
   * Updates the scene with the usable fields of `patch` and returns the new scene. Refuses a
   * scene without a location or a title.
   */
  updateScene(patch: Record<string, unknown>): SceneState {
    const scene = (this.storedScene ?? Scene.default()).updatedWith(patch).toData();

    this.apply(new SceneUpdatedEvent(this.id, scene));

    return scene;
  }

  /**
   * Gives a session without a stored scene the default scene, so its scene is stored from then on.
   * Returns whether it did; a session with a scene keeps it.
   */
  settleScene(): boolean {
    if (this.storedScene) {
      return false;
    }

    this.apply(new SceneUpdatedEvent(this.id, Scene.default().toData()));

    return true;
  }

  /** Adds an exchange between the player and the GM to the recap, and returns the new recap. */
  recordExchange(playerInput: string, gmResponse: string): string {
    const recap = this.currentRecap.withExchange(playerInput, gmResponse).text;

    this.apply(new RecapUpdatedEvent(this.id, recap));

    return recap;
  }

  /** Closes an open session and returns true; a closed session stays as it is, and returns false. */
  end(): boolean {
    if (this.lifecycle === 'closed') {
      return false;
    }

    this.apply(new SessionEndedEvent(this.id, this.campaignId));

    return true;
  }

  protected onSceneUpdatedEvent(event: SceneUpdatedEvent): void {
    this.storedScene = Scene.of(event.scene);
  }

  protected onRecapUpdatedEvent(event: RecapUpdatedEvent): void {
    this.currentRecap = Recap.of(event.recap);
  }

  protected onSessionEndedEvent(): void {
    this.lifecycle = 'closed';
  }
}
