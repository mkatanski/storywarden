import { describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import type { CharacterDerivedStateRecord } from '../../domain/advancement.types';
import { AdvancementDerivedStateService } from '../advancement/advancement-derived-state.service';
import { CharacterDerivedStateRepository } from '../ports/character-derived-state.repository';
import { charactersCampaign } from '../../testing/characters-contexts';
import {
  charactersSystem,
  StaticAdvancementProviders,
  StaticCharactersSystemSource
} from '../../testing/characters-systems';
import { AdvancementGrantedPowers } from './advancement-granted-powers';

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

/** A campaign whose module compiles advancement, and one whose module does not. */
const withAdvancement = charactersCampaign('campaign-1', {
  system: { systemModuleId: 'dnd5e-basic', systemModuleVersion: '1.0.0' }
});
const withoutAdvancement = charactersCampaign('campaign-2');

/** A derived-state store that holds at most one record. */
class OneRecordRepository extends CharacterDerivedStateRepository {
  constructor(private readonly record: CharacterDerivedStateRecord | null) {
    super();
  }

  override upsert(): void {
    throw new Error('The granted powers only read derived state.');
  }

  override get(characterId: string): CharacterDerivedStateRecord | null {
    return characterId === this.record?.characterId ? this.record : null;
  }
}

function powersWith(record: CharacterDerivedStateRecord | null) {
  return new AdvancementGrantedPowers(
    new AdvancementDerivedStateService(
      new OneRecordRepository(record),
      new StaticAdvancementProviders({
        dnd5e_srd_v1: {
          id: 'dnd5e_srd_v1',
          version: '1',
          compile: () => {
            throw new Error('The granted powers compile nothing.');
          }
        }
      }),
      new StaticCharactersSystemSource(
        charactersSystem(),
        charactersSystem({
          id: 'dnd5e-basic',
          version: '1.0.0',
          advancementDerivedActorState: {
            provider: 'dnd5e_srd_v1',
            configPath: 'capabilities/advancement-derived-state.yaml',
            config: { canonicalAdvancementPath: '/mechanics/advancement' }
          }
        })
      )
    )
  );
}

describe('AdvancementGrantedPowers', () => {
  it("lists the access refs among the character's derived outputs", () => {
    const powers = powersWith(derivedState);

    expect(powers.listGrantedPowerRefs(withAdvancement, owner)).toEqual([
      { kind: 'spell', id: 'bless' },
      { kind: 'spell', id: 'aid' }
    ]);
  });

  it('grants nothing to a character without compiled state', () => {
    const powers = powersWith(null);

    expect(powers.listGrantedPowerRefs(withAdvancement, owner)).toEqual([]);
  });

  it('grants nothing when the system has no advancement capability', () => {
    expect(powersWith(derivedState).listGrantedPowerRefs(withoutAdvancement, owner)).toEqual([]);
  });
});
