import { describe, it } from 'vitest';
import { expect } from '../../../support/expect.js';
import type { CharacterDerivedStateRecord } from '#domains/actors/advancement/character-derived-state-repository.js';
import type { AdvancementDerivedStateService } from '#domains/actors/advancement/service.js';
import { AdvancementGrantedPowers } from '#domains/actors/owned-collections/granted-powers.js';

const owner = { kind: 'character', id: 'pc_1' } as const;

const derivedState: CharacterDerivedStateRecord = {
  characterId: 'pc_1',
  advancementState: { tracks: [] },
  document: {
    providerId: 'dnd5e_srd_v1',
    providerVersion: '1',
    sourceSheetVersion: 1,
    compiledAt: '2026-11-27T10:00:00.000Z',
    outputs: [
      { kind: 'numeric_value', id: 'armor_class', value: 16 },
      { kind: 'access_ref', id: 'prepared_spell', ref: { kind: 'spell', id: 'bless' } },
      { kind: 'access_ref', id: 'prepared_spell', ref: { kind: 'spell', id: 'aid' } },
      { kind: 'flag', id: 'spellcaster', value: true }
    ]
  }
};

function serviceWith(record: CharacterDerivedStateRecord | null) {
  const service: Pick<AdvancementDerivedStateService, 'get'> = {
    get: (characterId) => (characterId === record?.characterId ? record : null)
  };

  return service;
}

describe('AdvancementGrantedPowers', () => {
  it("lists the access refs among the character's derived outputs", () => {
    const powers = new AdvancementGrantedPowers(serviceWith(derivedState));

    expect(powers.listGrantedPowerRefs(owner)).toEqual([
      { kind: 'spell', id: 'bless' },
      { kind: 'spell', id: 'aid' }
    ]);
  });

  it('grants nothing to a character without compiled state', () => {
    const powers = new AdvancementGrantedPowers(serviceWith(null));

    expect(powers.listGrantedPowerRefs(owner)).toEqual([]);
  });

  it('grants nothing when the system has no advancement capability', () => {
    expect(new AdvancementGrantedPowers(undefined).listGrantedPowerRefs(owner)).toEqual([]);
  });
});
