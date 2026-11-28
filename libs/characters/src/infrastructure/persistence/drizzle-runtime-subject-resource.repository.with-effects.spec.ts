import { describe, expect, it } from 'vitest';
import { drizzleDatabaseOn, seedCampaign } from '@storywarden/core/testing';
import { DrizzleCharacterRepository } from './drizzle-character.repository';
import { DrizzleRuntimeSubjectEffectRepository } from './drizzle-runtime-subject-effect.repository';
import { DrizzleRuntimeSubjectResourceRepository } from './drizzle-runtime-subject-resource.repository';
import { createDatabase, runMigrations } from '@storywarden/core/database';

const pc1 = { kind: 'character' as const, id: 'pc_1' };

function seedRuntimeCharacter() {
  const db = createDatabase(':memory:');
  runMigrations(db);

  const drizzle = drizzleDatabaseOn(db);
  const characters = new DrizzleCharacterRepository(drizzle);
  const campaignId = seedCampaign(db, {
    name: 'Ashfall',
    playMode: 'solo',
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0'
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
    resourceRepo: new DrizzleRuntimeSubjectResourceRepository(drizzle),
    effectRepo: new DrizzleRuntimeSubjectEffectRepository(drizzle)
  };
}

describe('character state repositories', () => {
  it('stores one runtime resource row per character and resource id', () => {
    const { resourceRepo } = seedRuntimeCharacter();

    resourceRepo.upsert({
      subject: pc1,
      resourceId: 'stamina',
      currentValue: 6,
      maxValue: 6,
      visibility: 'public'
    });

    resourceRepo.upsert({
      subject: pc1,
      resourceId: 'stamina',
      currentValue: 4,
      maxValue: 8,
      visibility: 'owner_audit'
    });

    expect(resourceRepo.get(pc1, 'stamina')).toEqual(
      expect.objectContaining({
        subject: pc1,
        resourceId: 'stamina',
        currentValue: 4,
        maxValue: 8,
        visibility: 'owner_audit'
      })
    );

    expect(resourceRepo.listBySubject(pc1)).toEqual([
      expect.objectContaining({
        subject: pc1,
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
        subject: pc1,
        resourceId: 'stamina',
        currentValue: 4.5,
        maxValue: 6,
        visibility: 'public'
      });
    }).toThrow("CHECK constraint failed: typeof(current_value) = 'integer' AND current_value >= 0");

    expect(() => {
      resourceRepo.upsert({
        subject: pc1,
        resourceId: 'stamina',
        currentValue: 4,
        maxValue: 6.5,
        visibility: 'public'
      });
    }).toThrow("CHECK constraint failed: typeof(max_value) = 'integer' AND max_value >= 0");
  });

  it('rejects runtime resource values above the maximum', () => {
    const { resourceRepo } = seedRuntimeCharacter();

    expect(() => {
      resourceRepo.upsert({
        subject: pc1,
        resourceId: 'stamina',
        currentValue: 7,
        maxValue: 6,
        visibility: 'public'
      });
    }).toThrow('CHECK constraint failed: current_value <= max_value');
  });

  it('enforces one active effect per exclusive slot per character', () => {
    const { effectRepo } = seedRuntimeCharacter();

    effectRepo.create({
      id: 'fx_1',
      subject: pc1,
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
      subject: pc1,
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
        subject: pc1,
        effectId: 'watchful_focus',
        status: 'active',
        exclusiveSlotKey: 'focus'
      })
    );

    expect(effectRepo.listBySubject(pc1)).toEqual([
      expect.objectContaining({
        id: 'fx_2',
        subject: pc1,
        effectId: 'lingering_worry',
        status: 'expired'
      }),
      expect.objectContaining({
        id: 'fx_1',
        subject: pc1,
        effectId: 'watchful_focus',
        status: 'active'
      })
    ]);

    expect(effectRepo.listActiveBySubject(pc1)).toEqual([
      expect.objectContaining({
        id: 'fx_1',
        subject: pc1,
        effectId: 'watchful_focus',
        status: 'active'
      })
    ]);

    expect(() => {
      effectRepo.create({
        id: 'fx_3',
        subject: pc1,
        effectId: 'second_focus',
        status: 'active',
        visibility: 'public',
        exclusiveSlotKey: 'focus',
        durationJson: JSON.stringify({ kind: 'indefinite' }),
        stateJson: '{}',
        appliedAt: '2026-04-19T10:05:00.000Z'
      });
    }).toThrow(
      'UNIQUE constraint failed: runtime_subject_effect_states.subject_kind, runtime_subject_effect_states.subject_id, runtime_subject_effect_states.exclusive_slot_key'
    );
  });
});
