import { describe, expect, it } from 'vitest';
import { CheckVisibility } from './check-visibility';

const publicView = CheckVisibility.of('public');
const hidden = CheckVisibility.of('hidden');

describe('CheckVisibility', () => {
  it('hides a hidden roll and shows an open one', () => {
    expect(CheckVisibility.ofRoll('hidden_roll').equals(hidden)).toBe(true);
    expect(CheckVisibility.ofRoll('rolled').equals(publicView)).toBe(true);
    expect(CheckVisibility.ofRoll('hidden_roll').isHidden).toBe(true);
    expect(CheckVisibility.ofRoll('rolled').level).toBe('public');
  });

  it('is hidden when either of two facts shown together is', () => {
    expect(publicView.and(publicView).level).toBe('public');
    expect(publicView.and(hidden).level).toBe('hidden');
    expect(hidden.and(publicView).level).toBe('hidden');
    expect(hidden.and(hidden).level).toBe('hidden');
  });

  it('hides a result from the players in the event log when its roll or its target is hidden', () => {
    expect(CheckVisibility.ofEvent('public', 'public')).toBe('public');
    expect(CheckVisibility.ofEvent('hidden', 'public')).toBe('gm_hidden');
    expect(CheckVisibility.ofEvent('public', 'hidden')).toBe('gm_hidden');
    expect(CheckVisibility.ofEvent('hidden', 'hidden')).toBe('gm_hidden');
  });
});
