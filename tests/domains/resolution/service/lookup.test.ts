import { describe, expect, it } from 'vitest';
import { ResolutionLookup, type ResolutionSubject } from '#domains/resolution/service/lookup.js';
import type { ResolutionProfile, SummedValue } from '#domains/resolution/types.js';

const modifier: SummedValue = { terms: [{ label: 'Flat', source: 'constant', value: 1 }] };

const profiles: ResolutionProfile[] = [
  { id: 'stealth', kind: 'check', modifier },
  { id: 'dex_save', kind: 'save', modifier },
  {
    id: 'longsword',
    kind: 'attack',
    modifier,
    target: {
      label: 'Armor class',
      source: 'derived_cache',
      scope: 'opponent',
      path: '/armor_class',
      targetKind: 'armor_class'
    }
  },
  {
    id: 'grapple',
    kind: 'contest',
    actorModifier: modifier,
    opponentModifier: modifier,
    ties: 'opponent_wins'
  }
];

const hero: ResolutionSubject = { moduleSheet: { name: 'Hero' }, derivedCache: {} };

function createLookup() {
  return new ResolutionLookup(profiles, {
    find: (subject) => (subject.kind === 'character' && subject.id === 'pc-1' ? hero : null)
  });
}

describe('ResolutionLookup', () => {
  it('returns each profile by id from the getter for its kind', () => {
    const lookup = createLookup();

    expect(lookup.getCheckProfile('stealth').id).toBe('stealth');
    expect(lookup.getSaveProfile('dex_save').id).toBe('dex_save');
    expect(lookup.getAttackProfile('longsword').id).toBe('longsword');
    expect(lookup.getContestProfile('grapple').id).toBe('grapple');
  });

  it('reports an unknown profile id and a profile of another kind the same way', () => {
    const lookup = createLookup();

    expect(() => lookup.getCheckProfile('missing')).toThrowError(
      'Resolution profile not found: missing'
    );
    expect(() => lookup.getCheckProfile('dex_save')).toThrowError(
      'Resolution profile not found: dex_save'
    );
    expect(() => lookup.getSaveProfile('stealth')).toThrowError(
      'Resolution profile not found: stealth'
    );
    expect(() => lookup.getAttackProfile('grapple')).toThrowError(
      'Resolution profile not found: grapple'
    );
    expect(() => lookup.getContestProfile('longsword')).toThrowError(
      'Resolution profile not found: longsword'
    );
  });

  it('returns the runtime subject a reference names', () => {
    expect(createLookup().getRuntimeSubject({ kind: 'character', id: 'pc-1' })).toBe(hero);
  });

  it('rejects an invalid reference and names the missing subject by kind', () => {
    const lookup = createLookup();

    expect(() => lookup.getRuntimeSubject('pc-1')).toThrowError(
      'Resolution subject not found: invalid subject reference'
    );
    expect(() => lookup.getRuntimeSubject({ kind: 'character', id: 'pc-2' })).toThrowError(
      'Resolution character not found: pc-2'
    );
    expect(() => lookup.getRuntimeSubject({ kind: 'encounter_entity', id: 'npc-1' })).toThrowError(
      'Resolution subject not found: encounter_entity:npc-1'
    );
  });
});
