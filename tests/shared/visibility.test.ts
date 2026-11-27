import { describe, expect, it } from 'vitest';
import { mostRestrictiveVisibility } from '#shared/visibility.js';

describe('mostRestrictiveVisibility', () => {
  it('uses explicit most-restrictive precedence rather than input order', () => {
    expect(mostRestrictiveVisibility(['reveal_later', 'gm_hidden', 'owner_audit'])).toBe(
      'gm_hidden'
    );
    expect(mostRestrictiveVisibility(['owner_audit', 'reveal_later', 'gm_hidden'])).toBe(
      'gm_hidden'
    );
    expect(mostRestrictiveVisibility(['public', 'reveal_later', 'owner_audit'])).toBe(
      'owner_audit'
    );
    expect(mostRestrictiveVisibility([])).toBe('public');
  });
});
