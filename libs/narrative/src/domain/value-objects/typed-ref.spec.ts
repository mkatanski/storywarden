import { describe, expect, it } from 'vitest';
import { TypedRef } from './typed-ref';

describe('TypedRef', () => {
  it('reads its kind and id, and equals a ref of the same kind and id', () => {
    const ref = TypedRef.of({ kind: 'npc', id: 'seer' });

    expect(ref.kind).toBe('npc');
    expect(ref.id).toBe('seer');
    expect(ref.equals(TypedRef.of({ kind: 'npc', id: 'seer' }))).toBe(true);
    expect(ref.equals(TypedRef.of({ kind: 'location', id: 'seer' }))).toBe(false);
  });

  it('keeps its own copy of the ref it was given', () => {
    const given = { kind: 'npc' as const, id: 'seer' };

    TypedRef.of(given);

    expect(Object.isFrozen(given)).toBe(false);
  });

  it('tells whether its kind is one of a role', () => {
    const ref = TypedRef.of({ kind: 'character', id: 'pc-1' });

    expect(ref.isOneOf(['character', 'npc'])).toBe(true);
    expect(ref.isOneOf(['location'])).toBe(false);
  });

  it('orders refs by kind, then by id', () => {
    const seer = TypedRef.of({ kind: 'npc', id: 'seer' });

    expect(seer.compare(TypedRef.of({ kind: 'npc', id: 'oracle' }))).toBeGreaterThan(0);
    expect(seer.compare(TypedRef.of({ kind: 'location', id: 'zz' }))).toBeGreaterThan(0);
    expect(seer.compare(TypedRef.of({ kind: 'npc', id: 'seer' }))).toBe(0);
  });

  it('tells whether stored kind and id columns name it', () => {
    const seer = TypedRef.of({ kind: 'npc', id: 'seer' });

    expect(seer.isStoredAs('npc', 'seer')).toBe(true);
    expect(seer.isStoredAs('npc', 'oracle')).toBe(false);
    expect(seer.isStoredAs(null, null)).toBe(false);
  });
});
