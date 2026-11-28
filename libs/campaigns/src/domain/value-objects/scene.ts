import { ValueObject } from '@storywarden/shared/domain';
import { InvalidSceneUpdateError } from '../invalid-scene-update.error';
import type { SceneState } from '../scene.types';

/** The scene a session starts at, until the GM frames another. */
export const DEFAULT_SCENE_STATE: SceneState = {
  locationId: 'camp',
  title: 'At Camp',
  summary: 'The party regroups while the next scene takes shape.',
  activeNpcIds: [],
  openThreads: [],
  round: 0
};

function coerceStringArray(value: unknown, fallback: string[]) {
  if (!Array.isArray(value)) {
    return fallback;
  }

  return value.map((entry) => String(entry));
}

/**
 * The scene of a session: where the party is, who is present, the threads framing it and the
 * round. An update keeps every field the patch leaves out or gives an unusable value for, and
 * refuses a scene without a location or a title.
 */
export class Scene extends ValueObject<SceneState> {
  private constructor(state: SceneState) {
    super(state);
  }

  /** The scene a session starts at. */
  static default(): Scene {
    return new Scene(DEFAULT_SCENE_STATE);
  }

  /** A scene as it was stored. */
  static of(state: SceneState): Scene {
    return new Scene(state);
  }

  /**
   * This scene with the fields of `patch` that hold a usable value: a non-blank location id or
   * title, any summary, string arrays (each entry turned into a string), and a round that is a
   * whole number of at least zero.
   */
  updatedWith(patch: Record<string, unknown>): Scene {
    const current = this.value;
    const round =
      typeof patch.round === 'number' && Number.isInteger(patch.round) && patch.round >= 0
        ? patch.round
        : current.round;
    const next = {
      locationId:
        typeof patch.locationId === 'string' && patch.locationId.trim()
          ? patch.locationId
          : current.locationId,
      title: typeof patch.title === 'string' && patch.title.trim() ? patch.title : current.title,
      summary: typeof patch.summary === 'string' ? patch.summary : current.summary,
      activeNpcIds: coerceStringArray(patch.activeNpcIds, [...current.activeNpcIds]),
      openThreads: coerceStringArray(patch.openThreads, [...current.openThreads]),
      round
    } satisfies SceneState;

    if (!next.locationId.trim() || !next.title.trim()) {
      throw new InvalidSceneUpdateError();
    }

    return new Scene(next);
  }

  /** The scene as plain data, in the key order the scene tools and the event log carry. */
  toData(): SceneState {
    const { locationId, title, summary, activeNpcIds, openThreads, round } = this.value;

    return {
      locationId,
      title,
      summary,
      activeNpcIds: [...activeNpcIds],
      openThreads: [...openThreads],
      round
    };
  }
}
