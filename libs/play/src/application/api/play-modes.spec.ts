import { describe, expect, it } from 'vitest';

import { parsePlayMode } from './play-modes';

describe('play modes', () => {
  it('parses every supported play mode', () => {
    expect(['solo', 'kids', 'mixed'].map(parsePlayMode)).toEqual(['solo', 'kids', 'mixed']);
  });

  it('parses a trimmed play mode', () => {
    expect(parsePlayMode(' kids ')).toBe('kids');
  });

  it('returns null for an unknown play mode', () => {
    expect(parsePlayMode('party')).toBeNull();
  });
});
