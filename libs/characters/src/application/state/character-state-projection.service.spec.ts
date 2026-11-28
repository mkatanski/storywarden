import { describe, expect, it } from 'vitest';
import { CharacterStateProjectionService } from './character-state-projection.service';
import type { EffectsDocument, ResourcesDocument } from '../../domain/character-state.types';
import { drizzleDatabaseOn, seedCampaign } from '@storywarden/core/testing';
import { charactersCampaign } from '../../testing/characters-contexts';
import { charactersSystem, StaticCharactersSystemSource } from '../../testing/characters-systems';
import { DrizzleRuntimeSubjectEffectRepository } from '../../infrastructure/persistence/drizzle-runtime-subject-effect.repository';
import { DrizzleCharacterRepository } from '../../infrastructure/persistence/drizzle-character.repository';
import { DrizzleRuntimeSubjectResourceRepository } from '../../infrastructure/persistence/drizzle-runtime-subject-resource.repository';
import { DrizzleRuntimeSubjectStateRepository } from '../../infrastructure/persistence/drizzle-runtime-subject-state.repository';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import { defined } from '@storywarden/shared/testing';

function createContext() {
  const db = createDatabase(':memory:');
  runMigrations(db);

  const drizzle = drizzleDatabaseOn(db);
  const characters = new DrizzleCharacterRepository(drizzle);
  const resourceRepo = new DrizzleRuntimeSubjectResourceRepository(drizzle);
  const effectRepo = new DrizzleRuntimeSubjectEffectRepository(drizzle);
  const campaignId = seedCampaign(db, {
    name: 'Ashfall',
    playMode: 'solo',
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0'
  });
  const characterId = 'pc_1';

  characters.upsert({
    id: characterId,
    campaignId,
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0',
    kind: 'player',
    sheetVersion: 1,
    moduleSheet: {
      mechanics: {
        core: {
          staminaStart: -1,
          staminaCap: 6
        }
      }
    },
    derivedCache: {
      caps: {
        focusStart: 1,
        focusMax: 2
      }
    }
  });

  const systems = new StaticCharactersSystemSource(
    charactersSystem({
      resources: {
        resources: [
          {
            id: 'stamina',
            visibility: 'public',
            initialValue: {
              kind: 'character_pointer',
              source: 'module_sheet',
              path: '/mechanics/core/staminaStart',
              default: 3
            },
            maxValue: {
              kind: 'character_pointer',
              source: 'module_sheet',
              path: '/mechanics/core/staminaCap',
              default: 6
            }
          },
          {
            id: 'focus',
            visibility: 'owner_audit',
            initialValue: {
              kind: 'character_pointer',
              source: 'derived_cache',
              path: '/caps/focusStart',
              default: 1
            },
            maxValue: {
              kind: 'character_pointer',
              source: 'derived_cache',
              path: '/caps/focusMax',
              default: 2
            }
          }
        ],
        recoveries: []
      } satisfies ResourcesDocument,
      effects: {
        effects: [
          {
            id: 'focus',
            visibility: 'public',
            exclusiveBehavior: 'reject',
            duration: {
              kind: 'indefinite'
            }
          }
        ]
      } satisfies EffectsDocument
    })
  );

  return {
    campaign: charactersCampaign(campaignId),
    character: defined(characters.get(characterId), 'seeded character'),
    effectRepo,
    resourceRepo,
    projectionService: new CharacterStateProjectionService(
      new DrizzleRuntimeSubjectStateRepository(drizzle),
      systems
    )
  };
}

describe('CharacterStateProjectionService', () => {
  it('seeds missing runtime resource rows from module definitions', () => {
    const { campaign, character, effectRepo, resourceRepo, projectionService } = createContext();

    const result = projectionService.reconcileCharacterState(campaign, {
      character,
      trigger: 'created'
    });

    expect(result).toEqual({
      trigger: 'created',
      initializedResources: ['stamina', 'focus'],
      clampedResources: [],
      maxValueChangedResources: [],
      visibilityChangedResources: []
    });

    expect(resourceRepo.listBySubject({ kind: 'character', id: character.id })).toEqual([
      expect.objectContaining({
        subject: { kind: 'character', id: character.id },
        resourceId: 'focus',
        currentValue: 1,
        maxValue: 2,
        visibility: 'owner_audit'
      }),
      expect.objectContaining({
        subject: { kind: 'character', id: character.id },
        resourceId: 'stamina',
        currentValue: 3,
        maxValue: 6,
        visibility: 'public'
      })
    ]);

    expect(effectRepo.listActiveBySubject({ kind: 'character', id: character.id })).toEqual([]);
  });

  it('preserves current values on reload and clamps only when maxValue drops', () => {
    const { campaign, character, resourceRepo, projectionService } = createContext();

    projectionService.reconcileCharacterState(campaign, {
      character,
      trigger: 'created'
    });

    resourceRepo.upsert({
      subject: { kind: 'character', id: character.id },
      resourceId: 'stamina',
      currentValue: 5,
      maxValue: 6,
      visibility: 'public'
    });

    const preservedReload = projectionService.reconcileCharacterState(campaign, {
      character,
      trigger: 'reloaded'
    });

    expect(preservedReload).toEqual({
      trigger: 'reloaded',
      initializedResources: [],
      clampedResources: [],
      maxValueChangedResources: [],
      visibilityChangedResources: []
    });
    expect(resourceRepo.get({ kind: 'character', id: character.id }, 'stamina')).toEqual(
      expect.objectContaining({
        currentValue: 5,
        maxValue: 6
      })
    );

    const clampedReload = projectionService.reconcileCharacterState(campaign, {
      character: {
        ...character,
        moduleSheet: {
          ...character.moduleSheet,
          mechanics: {
            core: {
              staminaStart: -1,
              staminaCap: 4
            }
          }
        }
      },
      trigger: 'reloaded'
    });

    expect(clampedReload).toEqual({
      trigger: 'reloaded',
      initializedResources: [],
      clampedResources: [
        {
          resourceId: 'stamina',
          fromCurrentValue: 5,
          toCurrentValue: 4
        }
      ],
      maxValueChangedResources: [
        {
          resourceId: 'stamina',
          fromMaxValue: 6,
          toMaxValue: 4
        }
      ],
      visibilityChangedResources: []
    });
    expect(resourceRepo.get({ kind: 'character', id: character.id }, 'stamina')).toEqual(
      expect.objectContaining({
        currentValue: 4,
        maxValue: 4
      })
    );
  });

  it('reports max-value and visibility-only changes when current value does not need clamping', () => {
    const { campaign, character, resourceRepo, projectionService } = createContext();

    projectionService.reconcileCharacterState(campaign, {
      character,
      trigger: 'created'
    });

    resourceRepo.upsert({
      subject: { kind: 'character', id: character.id },
      resourceId: 'stamina',
      currentValue: 5,
      maxValue: 5,
      visibility: 'gm_hidden'
    });

    const reloaded = projectionService.reconcileCharacterState(campaign, {
      character,
      trigger: 'reloaded'
    });

    expect(reloaded).toEqual({
      trigger: 'reloaded',
      initializedResources: [],
      clampedResources: [],
      maxValueChangedResources: [
        {
          resourceId: 'stamina',
          fromMaxValue: 5,
          toMaxValue: 6
        }
      ],
      visibilityChangedResources: [
        {
          resourceId: 'stamina',
          fromVisibility: 'gm_hidden',
          toVisibility: 'public'
        }
      ]
    });
    expect(resourceRepo.get({ kind: 'character', id: character.id }, 'stamina')).toEqual(
      expect.objectContaining({
        currentValue: 5,
        maxValue: 6,
        visibility: 'public'
      })
    );
  });

  it('fails when runtime resources are orphaned from module definitions', () => {
    const { campaign, character, projectionService, resourceRepo } = createContext();

    resourceRepo.upsert({
      subject: { kind: 'character', id: character.id },
      resourceId: 'orphaned',
      currentValue: 1,
      maxValue: 1,
      visibility: 'public'
    });

    expect(() =>
      projectionService.reconcileCharacterState(campaign, {
        character,
        trigger: 'reloaded'
      })
    ).toThrow(/Cannot reconcile runtime resources without definitions: orphaned/);
  });

  it('fails when active effects are orphaned from module definitions', () => {
    const { campaign, character, effectRepo, projectionService } = createContext();

    effectRepo.create({
      id: 'fx_1',
      subject: { kind: 'character', id: character.id },
      effectId: 'orphaned_effect',
      status: 'active',
      visibility: 'public',
      durationJson: JSON.stringify({ kind: 'indefinite' }),
      stateJson: '{}',
      appliedAt: '2026-04-19T10:00:00.000Z'
    });

    expect(() =>
      projectionService.reconcileCharacterState(campaign, {
        character,
        trigger: 'reloaded'
      })
    ).toThrow(/Cannot reconcile active effects without definitions: orphaned_effect/);
  });
});
