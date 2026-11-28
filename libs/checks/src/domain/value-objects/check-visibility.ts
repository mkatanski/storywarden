import { ValueObject, type Visibility } from '@storywarden/shared/domain';
import type { CheckVisibilityLevel } from '../check.types';

/**
 * Whether the players see a roll or a target: `public`, or `hidden` from them. A result keeps the
 * roll's visibility and the target's apart, and the event log hides the result from the players
 * when either is hidden.
 */
export class CheckVisibility extends ValueObject<CheckVisibilityLevel> {
  private constructor(level: CheckVisibilityLevel) {
    super(level);
  }

  static of(level: CheckVisibilityLevel): CheckVisibility {
    return new CheckVisibility(level);
  }

  /** A hidden roll is hidden from the players; an open roll is public. */
  static ofRoll(source: 'rolled' | 'hidden_roll'): CheckVisibility {
    return new CheckVisibility(source === 'hidden_roll' ? 'hidden' : 'public');
  }

  /**
   * How the event log stores a result with these roll and target visibilities: hidden from the
   * players (`gm_hidden`) when either is hidden, public otherwise.
   */
  static ofEvent(roll: CheckVisibilityLevel, target: CheckVisibilityLevel): Visibility {
    return CheckVisibility.of(roll).and(CheckVisibility.of(target)).isHidden
      ? 'gm_hidden'
      : 'public';
  }

  get level(): CheckVisibilityLevel {
    return this.value;
  }

  get isHidden(): boolean {
    return this.value === 'hidden';
  }

  /** The visibility of two facts shown together: hidden when either is. */
  and(other: CheckVisibility): CheckVisibility {
    return this.isHidden ? this : other;
  }
}
