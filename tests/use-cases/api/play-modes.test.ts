import { describe, expect, it } from 'vitest';

import { PLAY_MODES, parsePlayMode } from '#use-cases/index.js';

describe('play modes', () => {
  it('lists the supported play modes', () => {
    expect(PLAY_MODES).toEqual(['solo', 'kids', 'mixed']);
  });

  it('parses a trimmed play mode', () => {
    expect(parsePlayMode(' kids ')).toBe('kids');
  });

  it('returns null for an unknown play mode', () => {
    expect(parsePlayMode('party')).toBeNull();
  });
});
