import { describe, expect, it } from 'vitest';
import type { CheckSubject } from './lookup';
import { createCheckLookup } from '../../testing/checks-service-fixture';
import { checksCampaign } from '../../testing/checks-systems';
import type { CheckProfile, SummedValue } from '../../domain/check.types';

const modifier: SummedValue = { terms: [{ label: 'Flat', source: 'constant', value: 1 }] };

const profiles: CheckProfile[] = [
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

const hero: CheckSubject = { moduleSheet: { name: 'Hero' }, derivedCache: {} };

function createLookup() {
  return createCheckLookup(profiles, (subject) =>
    subject.kind === 'character' && subject.id === 'pc-1' ? hero : null
  );
}

describe('CheckLookup', () => {
  it('returns each profile by id from the getter for its kind', () => {
    const lookup = createLookup();

    expect(lookup.getCheckProfile(checksCampaign, 'stealth').id).toBe('stealth');
    expect(lookup.getSaveProfile(checksCampaign, 'dex_save').id).toBe('dex_save');
    expect(lookup.getAttackProfile(checksCampaign, 'longsword').id).toBe('longsword');
    expect(lookup.getContestProfile(checksCampaign, 'grapple').id).toBe('grapple');
  });

  it('reports an unknown profile id and a profile of another kind the same way', () => {
    const lookup = createLookup();

    expect(() => lookup.getCheckProfile(checksCampaign, 'missing')).toThrow(
      'Resolution profile not found: missing'
    );
    expect(() => lookup.getCheckProfile(checksCampaign, 'dex_save')).toThrow(
      'Resolution profile not found: dex_save'
    );
    expect(() => lookup.getSaveProfile(checksCampaign, 'stealth')).toThrow(
      'Resolution profile not found: stealth'
    );
    expect(() => lookup.getAttackProfile(checksCampaign, 'grapple')).toThrow(
      'Resolution profile not found: grapple'
    );
    expect(() => lookup.getContestProfile(checksCampaign, 'longsword')).toThrow(
      'Resolution profile not found: longsword'
    );
  });

  it('returns the runtime subject a reference names', () => {
    expect(
      createLookup().getRuntimeSubject(checksCampaign, { kind: 'character', id: 'pc-1' })
    ).toBe(hero);
  });

  it('rejects an invalid reference and names the missing subject by kind', () => {
    const lookup = createLookup();

    expect(() => lookup.getRuntimeSubject(checksCampaign, 'pc-1')).toThrow(
      'Resolution subject not found: invalid subject reference'
    );
    expect(() =>
      lookup.getRuntimeSubject(checksCampaign, { kind: 'character', id: 'pc-2' })
    ).toThrow('Resolution character not found: pc-2');
    expect(() =>
      lookup.getRuntimeSubject(checksCampaign, { kind: 'encounter_entity', id: 'npc-1' })
    ).toThrow('Resolution subject not found: encounter_entity:npc-1');
  });

  it('looks the profiles and the subjects up in the campaign of the call', () => {
    const lookup = createLookup();

    expect(() =>
      lookup.getCheckProfile(
        {
          ...checksCampaign,
          system: { systemModuleId: 'example-fantasy', systemModuleVersion: '0.1.0' }
        },
        'stealth'
      )
    ).toThrow('No system module example-fantasy@0.1.0 in this spec');
    expect(() =>
      lookup.getRuntimeSubject(
        { ...checksCampaign, campaignId: 'campaign-2' },
        { kind: 'character', id: 'pc-1' }
      )
    ).toThrow('Resolution character not found: pc-1');
  });
});
