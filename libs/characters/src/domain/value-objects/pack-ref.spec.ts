import { describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { PackRef } from './pack-ref';

describe('PackRef', () => {
  it('is the same entry when kind and id match', () => {
    const bless = PackRef.of({ kind: 'spell', id: 'bless' });

    expect(bless.equals(PackRef.of({ kind: 'spell', id: 'bless' }))).toBe(true);
    expect(bless.is({ kind: 'spell', id: 'bless' })).toBe(true);
    expect(bless.is({ kind: 'feature', id: 'bless' })).toBe(false);
    expect(bless.is({ kind: 'spell', id: 'bane' })).toBe(false);
  });

  it('reads back as plain data with its kind and id only', () => {
    const ref = PackRef.of({ kind: 'item', id: 'rope' });

    expect([ref.kind, ref.id]).toEqual(['item', 'rope']);
    expect(ref.toData()).toEqual({ kind: 'item', id: 'rope' });
  });
});
