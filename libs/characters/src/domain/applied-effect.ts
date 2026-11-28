import { Entity, type Visibility } from '@storywarden/shared/domain';
import { InvalidEffectRequestError } from './invalid-effect-request.error';
import type {
  ApplyEffectResult,
  RuntimeDuration,
  RuntimeSubjectEffectStatus
} from './runtime-subject-state.types';
import { EffectDuration } from './value-objects/effect-duration';

/** One applied effect, as its state is stored. */
export type AppliedEffectState = {
  id: string;
  effectId: string;
  status: RuntimeSubjectEffectStatus;
  visibility: Visibility;
  exclusiveSlotKey: string | null;
  durationJson: string;
};

/**
 * One application of a module-defined effect to a runtime subject, named by its effect state id:
 * where it is in its life, who may see it, the exclusive slot it holds, and how long it still
 * lasts. Its duration stays the stored JSON until a rule reads it, so an effect no rule reads never
 * fails on it. Only `RuntimeSubjectState` changes it.
 */
export class AppliedEffect extends Entity {
  private constructor(private readonly state: AppliedEffectState) {
    super(state.id);
  }

  static of(state: AppliedEffectState): AppliedEffect {
    return new AppliedEffect({
      id: state.id,
      effectId: state.effectId,
      status: state.status,
      visibility: state.visibility,
      exclusiveSlotKey: state.exclusiveSlotKey,
      durationJson: state.durationJson
    });
  }

  /** An effect state id as a request names it, trimmed; `InvalidEffectRequestError` when blank. */
  static parseId(effectStateId: string): string {
    const trimmed = effectStateId.trim();

    if (trimmed.length === 0) {
      throw InvalidEffectRequestError.stateId();
    }

    return trimmed;
  }

  get effectId(): string {
    return this.state.effectId;
  }

  get status(): RuntimeSubjectEffectStatus {
    return this.state.status;
  }

  get isActive(): boolean {
    return this.state.status === 'active';
  }

  get visibility(): Visibility {
    return this.state.visibility;
  }

  get exclusiveSlotKey(): string | null {
    return this.state.exclusiveSlotKey;
  }

  /** How long the effect still lasts; `InvalidEffectDurationError` when the stored JSON is not a duration. */
  duration(): EffectDuration {
    return EffectDuration.parseJson(this.state.durationJson);
  }

  /** The same effect, ended with `status`. */
  endedAs(status: Exclude<RuntimeSubjectEffectStatus, 'active'>): AppliedEffect {
    return new AppliedEffect({ ...this.state, status });
  }

  /** The same effect, running on with `duration`. */
  runningFor(duration: RuntimeDuration): AppliedEffect {
    return new AppliedEffect({ ...this.state, durationJson: JSON.stringify(duration) });
  }
}

/** An applied effect, with the active effect it superseded in its exclusive slot. */
export type EffectApplicationOutcome = {
  result: ApplyEffectResult;
  applied: AppliedEffect;
  superseded: AppliedEffect | null;
};
