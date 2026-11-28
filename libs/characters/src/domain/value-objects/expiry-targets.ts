import { ValueObject } from '@storywarden/shared/domain';
import { AppliedEffect } from '../applied-effect';
import { InvalidEffectRequestError } from '../invalid-effect-request.error';
import type { EffectDurationUpdate } from '../runtime-subject-state.types';
import { EffectDuration } from './effect-duration';

/** One effect to count down, and the duration it runs on with. */
export type DurationTarget = { effectStateId: string; duration: EffectDuration };

type Targets = { effectStateIds: string[]; durationUpdates: DurationTarget[] };

/**
 * The effects one expiry ends and the effects it counts down. Ids are trimmed, an effect to end is
 * named once however often the request lists it, an effect is counted down at most once, and no
 * effect is both ended and counted down.
 */
export class ExpiryTargets extends ValueObject<Targets> {
  private constructor(value: Targets) {
    super(value);
  }

  /**
   * The targets, checked in this order: every id, the duplicates among the updates, the overlap
   * with the effects to end, then every update's duration.
   */
  static of(input: {
    effectStateIds: readonly string[];
    durationUpdates: readonly EffectDurationUpdate[];
  }): ExpiryTargets {
    const effectStateIds = [
      ...new Set(input.effectStateIds.map((effectStateId) => AppliedEffect.parseId(effectStateId)))
    ];
    const updates = input.durationUpdates.map((update) => ({
      effectStateId: AppliedEffect.parseId(update.effectStateId),
      duration: update.duration
    }));
    const updated = new Set<string>();

    for (const { effectStateId } of updates) {
      if (updated.has(effectStateId)) {
        throw InvalidEffectRequestError.duplicateDurationUpdate(effectStateId);
      }

      updated.add(effectStateId);
    }

    const ending = new Set(effectStateIds);

    for (const { effectStateId } of updates) {
      if (ending.has(effectStateId)) {
        throw InvalidEffectRequestError.expiredAndUpdated(effectStateId);
      }
    }

    return new ExpiryTargets({
      effectStateIds,
      durationUpdates: updates.map(({ effectStateId, duration }) => ({
        effectStateId,
        duration: EffectDuration.parse(duration)
      }))
    });
  }

  /** The effects to end, in the order the request first names them. */
  get effectStateIds(): readonly string[] {
    return this.value.effectStateIds;
  }

  /** The effects to count down, in request order. */
  get durationUpdates(): readonly DurationTarget[] {
    return this.value.durationUpdates;
  }
}
