import { describe, expect, it } from 'vitest';
import { PolicyVersion } from './policy-version';

describe('PolicyVersion', () => {
  it('is the same entity as another instance of the same version', () => {
    expect(PolicyVersion.draft(2).equals(PolicyVersion.restore(2, 'active'))).toBe(true);
    expect(PolicyVersion.draft(2).equals(PolicyVersion.draft(3))).toBe(false);
  });

  it('becomes active from a draft or from superseded', () => {
    const draft = PolicyVersion.draft(2);
    const superseded = PolicyVersion.restore(1, 'superseded');

    draft.activate();
    superseded.activate();

    expect([draft.status, superseded.status]).toEqual(['active', 'active']);
  });

  it('is superseded only while it is active', () => {
    const active = PolicyVersion.initial(1);
    const draft = PolicyVersion.draft(2);

    active.supersede();
    draft.supersede();

    expect([active.status, draft.status]).toEqual(['superseded', 'draft']);
  });
});
