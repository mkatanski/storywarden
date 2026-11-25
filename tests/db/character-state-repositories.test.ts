import { describe, expect, it } from 'vitest';
import { createCampaignRepository } from '../../src/db/repositories/campaign-repository.js';
import { createCharacterRepository } from '../../src/db/repositories/character-repository.js';
import { createCharacterEffectRepository } from '../../src/db/repositories/character-effect-repository.js';
import { createCharacterResourceRepository } from '../../src/db/repositories/character-resource-repository.js';
import { createDatabase, runMigrations } from '../../src/db/database.js';

function seedRuntimeCharacter() {
  const db = createDatabase(':memory:');
  runMigrations(db);

  const campaigns = createCampaignRepository(db);
  const characters = createCharacterRepository(db);
  const campaignId = campaigns.create({
    name: 'Ashfall',
    playMode: 'solo'
  });

  characters.upsert({
    id: 'pc_1',
    campaignId,
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0',
    kind: 'player',
    sheetVersion: 1,
    moduleSheet: {
      identity: { name: 'Nim', archetype: 'Scout' },
      narrative: { origin: 'Road warden camp' },
      mechanics: { core: { focus: 'awareness' } }
    },
    derivedCache: {}
  });

  return {
    db,
    resourceRepo: createCharacterResourceRepository(db),
    effectRepo: createCharacterEffectRepository(db)
  };
}

describe('character state repositories', () => {
  it('stores one runtime resource row per character and resource id', () => {
    const { resourceRepo } = seedRuntimeCharacter();

    resourceRepo.upsert({
      characterId: 'pc_1',
      resourceId: 'stamina',
      currentValue: 6,
      maxValue: 6,
      visibility: 'public'
    });

    resourceRepo.upsert({
      characterId: 'pc_1',
      resourceId: 'stamina',
      currentValue: 4,
      maxValue: 8,
      visibility: 'owner_audit'
    });

    expect(resourceRepo.get('pc_1', 'stamina')).toEqual(
      expect.objectContaining({
        characterId: 'pc_1',
        resourceId: 'stamina',
        currentValue: 4,
        maxValue: 8,
        visibility: 'owner_audit'
      })
    );

    expect(resourceRepo.listByCharacter('pc_1')).toEqual([
      expect.objectContaining({
        characterId: 'pc_1',
        resourceId: 'stamina',
        currentValue: 4,
        maxValue: 8,
        visibility: 'owner_audit'
      })
    ]);
  });

  it('rejects fractional runtime resource values', () => {
    const { resourceRepo } = seedRuntimeCharacter();

    expect(() => {
      resourceRepo.upsert({
        characterId: 'pc_1',
        resourceId: 'stamina',
        currentValue: 4.5,
        maxValue: 6,
        visibility: 'public'
      });
    }).toThrow();

    expect(() => {
      resourceRepo.upsert({
        characterId: 'pc_1',
        resourceId: 'stamina',
        currentValue: 4,
        maxValue: 6.5,
        visibility: 'public'
      });
    }).toThrow();
  });

  it('rejects runtime resource values above the maximum', () => {
    const { resourceRepo } = seedRuntimeCharacter();

    expect(() => {
      resourceRepo.upsert({
        characterId: 'pc_1',
        resourceId: 'stamina',
        currentValue: 7,
        maxValue: 6,
        visibility: 'public'
      });
    }).toThrow();
  });

  it('enforces one active effect per exclusive slot per character', () => {
    const { effectRepo } = seedRuntimeCharacter();

    effectRepo.create({
      id: 'fx_1',
      characterId: 'pc_1',
      effectId: 'watchful_focus',
      status: 'active',
      visibility: 'public',
      exclusiveSlotKey: 'focus',
      durationJson: JSON.stringify({
        kind: 'step_count',
        counter: 'round',
        remaining: 10
      }),
      stateJson: '{}',
      appliedAt: '2026-04-19T10:00:00.000Z'
    });

    effectRepo.create({
      id: 'fx_2',
      characterId: 'pc_1',
      effectId: 'lingering_worry',
      status: 'expired',
      visibility: 'owner_audit',
      durationJson: JSON.stringify({
        kind: 'step_count',
        counter: 'scene',
        remaining: 0
      }),
      stateJson: JSON.stringify({ stacks: 0 }),
      appliedAt: '2026-04-19T09:30:00.000Z',
      endedAt: '2026-04-19T09:55:00.000Z'
    });

    expect(effectRepo.get('fx_1')).toEqual(
      expect.objectContaining({
        id: 'fx_1',
        characterId: 'pc_1',
        effectId: 'watchful_focus',
        status: 'active',
        exclusiveSlotKey: 'focus'
      })
    );

    expect(effectRepo.listByCharacter('pc_1')).toEqual([
      expect.objectContaining({
        id: 'fx_2',
        characterId: 'pc_1',
        effectId: 'lingering_worry',
        status: 'expired'
      }),
      expect.objectContaining({
        id: 'fx_1',
        characterId: 'pc_1',
        effectId: 'watchful_focus',
        status: 'active'
      })
    ]);

    expect(effectRepo.listActiveByCharacter('pc_1')).toEqual([
      expect.objectContaining({
        id: 'fx_1',
        characterId: 'pc_1',
        effectId: 'watchful_focus',
        status: 'active'
      })
    ]);

    expect(() => {
      effectRepo.create({
        id: 'fx_3',
        characterId: 'pc_1',
        effectId: 'second_focus',
        status: 'active',
        visibility: 'public',
        exclusiveSlotKey: 'focus',
        durationJson: JSON.stringify({ kind: 'indefinite' }),
        stateJson: '{}',
        appliedAt: '2026-04-19T10:05:00.000Z'
      });
    }).toThrow();
  });
});
