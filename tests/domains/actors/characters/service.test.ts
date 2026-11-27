import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import YAML from 'yaml';
import { describe, it, vi } from 'vitest';
import { defined } from '../../../support/defined.js';
import { expect } from '../../../support/expect.js';
import { CharacterStateProjectionService } from '#domains/actors/state/projection-service.js';
import { createDatabase, runMigrations } from '#infra/db/database.js';
import { SqliteCampaignRepository } from '#domains/campaign/campaign-repository.js';
import { SqliteRuntimeSubjectEffectRepository } from '#domains/actors/state/runtime-subject-effect-repository.js';
import { SqliteCharacterRepository } from '#domains/actors/characters/character-repository.js';
import { SqliteCharacterDerivedStateRepository } from '#domains/actors/advancement/character-derived-state-repository.js';
import { SqliteRuntimeSubjectResourceRepository } from '#domains/actors/state/runtime-subject-resource-repository.js';
import { SqliteOwnedItemRepository } from '#domains/actors/owned-collections/owned-item-repository.js';
import { SqlitePreparedPowerRepository } from '#domains/actors/owned-collections/prepared-power-repository.js';
import { CharacterService } from '#domains/actors/characters/service.js';
import { createCharacterSchemaValidator } from '#domains/actors/characters/schema-validator.js';
import { loadSystemModule } from '#domains/game-system/module-loader.js';
import { OwnedRuntimeCollectionsService } from '#domains/actors/owned-collections/service.js';
import { AdvancementDerivedStateService } from '#domains/actors/advancement/service.js';
import { builtInAdvancementProviders } from '#composition/advancement-providers.js';

function createTransactionRunner(db: Pick<ReturnType<typeof createDatabase>, 'transaction'>) {
  return <T>(work: () => T) => db.transaction(work)();
}

function createAdvancementDerivedStateServiceStub(derivedCacheView: Record<string, unknown>) {
  const compile = vi.fn(
    (input: {
      characterId: string;
      sheetVersion: number;
      moduleSheet: Record<string, unknown>;
      lookup: Record<string, unknown>;
    }) => ({
      advancementState: { tracks: [] },
      providerAdvancementView: { tracks: [] },
      document: {
        providerId: 'dnd5e_srd_v1',
        providerVersion: '1',
        sourceSheetVersion: input.sheetVersion,
        compiledAt: '2026-04-20T12:00:00.000Z',
        outputs: []
      },
      derivedCacheView
    })
  );
  const upsert = vi.fn();

  return {
    compile,
    upsert,
    service: {
      compile,
      upsert
    }
  };
}

const advancementLookup = {
  resolveTrackRef: vi.fn(() => ({ kind: 'class', id: 'fighter' })),
  resolveNumericScale: vi.fn(() => 2),
  resolveGrantedAccess: vi.fn(() => [])
};

function createDnd5eBasicLookup() {
  return {
    resolveTrackRef: () => ({ kind: 'class' as const, id: 'cleric' }),
    resolveNumericScale: ({ scaleId, rank }: { scaleId: string; rank: number }) =>
      scaleId === 'proficiency_bonus' && rank >= 1 ? 2 : 0,
    resolveGrantedAccess: () =>
      [
        'bless',
        'cure_wounds',
        'guiding_bolt',
        'shield_of_faith',
        'healing_word',
        'command',
        'detect_magic',
        'bane',
        'aid',
        'hold_person',
        'lesser_restoration',
        'prayer_of_healing',
        'spiritual_weapon',
        'zone_of_truth'
      ].map((id) => ({ kind: 'spell' as const, id }))
  };
}

describe('CharacterService', () => {
  it('imports from library, exports canonical YAML, reloads edits, and keeps runtime state in tables', () => {
    const dataDir = mkdtempSync(path.join(os.tmpdir(), 'codex-dm-characters-'));
    const db = createDatabase(path.join(dataDir, 'game.sqlite'));
    runMigrations(db);

    const campaigns = new SqliteCampaignRepository(db);
    const repo = new SqliteCharacterRepository(db);
    const resourceRepo = new SqliteRuntimeSubjectResourceRepository(db);
    const effectRepo = new SqliteRuntimeSubjectEffectRepository(db);
    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0'
    });
    const system = loadSystemModule(
      new URL('../../../../systems/example-fantasy/0.2.0/', import.meta.url),
      builtInAdvancementProviders
    );
    const stagedLibraryPath = path.join(
      defined(system.templates, 'example-fantasy templates').charactersRoot,
      'apprentice-scout.yaml'
    );

    const stagedLibraryCharacter: unknown = YAML.parse(readFileSync(stagedLibraryPath, 'utf8'));
    expect(stagedLibraryCharacter).not.toHaveProperty('resources');

    const service = new CharacterService({
      dataDir,
      repo,
      transaction: createTransactionRunner(db),
      advancementDerivedStateLookup: advancementLookup,
      projectionService: new CharacterStateProjectionService({
        resourceRepo,
        effectRepo,
        resources: system.resources,
        effects: system.effects
      }),
      system,
      validator: createCharacterSchemaValidator(system.character.schemaPath)
    });

    const imported = service.importLibraryCharacter({
      campaignId,
      templateId: 'apprentice-scout'
    });

    expect(imported).toEqual({
      characterId: imported.characterId,
      reconciliation: {
        trigger: 'imported',
        initializedResources: ['stamina'],
        clampedResources: [],
        maxValueChangedResources: [],
        visibilityChangedResources: []
      }
    });

    const importedCharacter = repo.get(imported.characterId);
    expect(importedCharacter).not.toBeNull();
    expect(defined(importedCharacter, 'imported character').moduleSheet).not.toHaveProperty(
      'resources'
    );
    expect(resourceRepo.listBySubject({ kind: 'character', id: imported.characterId })).toEqual([
      expect.objectContaining({
        subject: { kind: 'character', id: imported.characterId },
        resourceId: 'stamina',
        currentValue: 6,
        maxValue: 6,
        visibility: 'public'
      })
    ]);

    expect(service.listSummaries(campaignId)).toEqual([
      {
        id: imported.characterId,
        kind: 'player',
        displayName: 'Tamsin Vale',
        summary: ['Scout', 'Border watch apprentice'],
        sourceLibraryId: 'apprentice-scout'
      }
    ]);

    const exported = service.exportCharacter({
      campaignId,
      characterId: imported.characterId
    });
    expect(readFileSync(exported.filePath, 'utf8')).toContain('identity:');

    writeFileSync(
      exported.filePath,
      [
        'identity:',
        '  name: Tamsin Vale',
        '  archetype: Scout',
        'narrative:',
        '  origin: River watch',
        'mechanics:',
        '  core:',
        '    focus: awareness'
      ].join('\n'),
      'utf8'
    );

    resourceRepo.upsert({
      subject: { kind: 'character', id: imported.characterId },
      resourceId: 'stamina',
      currentValue: 4,
      maxValue: 6,
      visibility: 'public'
    });

    const reloaded = service.reloadCharacter({
      campaignId,
      characterId: imported.characterId
    });

    expect(reloaded).toEqual({
      reconciliation: {
        trigger: 'reloaded',
        initializedResources: [],
        clampedResources: [],
        maxValueChangedResources: [],
        visibilityChangedResources: []
      }
    });

    const reloadedCharacter = repo.get(imported.characterId);
    expect(reloadedCharacter).not.toBeNull();
    expect(defined(reloadedCharacter, 'reloaded character').moduleSheet).not.toHaveProperty(
      'resources'
    );
    expect(resourceRepo.get({ kind: 'character', id: imported.characterId }, 'stamina')).toEqual(
      expect.objectContaining({
        currentValue: 4,
        maxValue: 6,
        visibility: 'public'
      })
    );

    expect(service.listSummaries(campaignId)[0]?.summary).toEqual(['Scout', 'River watch']);
  }, 15000);

  it('rebuilds derived cache from provider view and summary fields on reload for derived-cache-backed resources', () => {
    const dataDir = mkdtempSync(path.join(os.tmpdir(), 'codex-dm-characters-'));
    const db = createDatabase(path.join(dataDir, 'game.sqlite'));
    runMigrations(db);

    const campaigns = new SqliteCampaignRepository(db);
    const repo = new SqliteCharacterRepository(db);
    const resourceRepo = new SqliteRuntimeSubjectResourceRepository(db);
    const effectRepo = new SqliteRuntimeSubjectEffectRepository(db);
    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0'
    });
    const system = loadSystemModule(
      new URL('../../../../systems/example-fantasy/0.2.0/', import.meta.url),
      builtInAdvancementProviders
    );
    const advancementDerivedState = createAdvancementDerivedStateServiceStub({
      caps: {
        focusCurrent: 5,
        focusMax: 8
      }
    });
    const service = new CharacterService({
      dataDir,
      repo,
      transaction: createTransactionRunner(db),
      advancementDerivedStateLookup: advancementLookup,
      advancementDerivedStateService: advancementDerivedState.service,
      projectionService: new CharacterStateProjectionService({
        resourceRepo,
        effectRepo,
        resources: {
          resources: [
            {
              id: 'focus',
              visibility: 'public',
              initialValue: {
                kind: 'character_pointer',
                source: 'derived_cache',
                path: '/caps/focusCurrent',
                default: 0
              },
              maxValue: {
                kind: 'character_pointer',
                source: 'derived_cache',
                path: '/caps/focusMax',
                default: 0
              }
            }
          ],
          recoveries: []
        },
        effects: {
          effects: []
        }
      }),
      system,
      validator: createCharacterSchemaValidator(system.character.schemaPath)
    });

    const imported = service.importLibraryCharacter({
      campaignId,
      templateId: 'apprentice-scout'
    });
    const characterId = imported.characterId;
    const importedRecord = repo.get(characterId);

    expect(importedRecord).not.toBeNull();
    expect(advancementDerivedState.compile).toHaveBeenCalledTimes(1);
    expect(advancementDerivedState.compile).toHaveBeenCalledWith(
      expect.objectContaining({
        lookup: advancementLookup
      })
    );
    expect(repo.get(characterId)?.derivedCache).toEqual(
      expect.objectContaining({
        displayName: 'Tamsin Vale',
        summary: ['Scout', 'Border watch apprentice'],
        caps: {
          focusCurrent: 5,
          focusMax: 8
        }
      })
    );

    const importedCharacterRecord = defined(importedRecord, 'imported character record');
    repo.upsert({
      ...importedCharacterRecord,
      derivedCache: {
        ...importedCharacterRecord.derivedCache,
        caps: {
          focusCurrent: 5,
          focusMax: 8
        },
        retainedFlag: true
      }
    });

    resourceRepo.upsert({
      subject: { kind: 'character', id: characterId },
      resourceId: 'focus',
      currentValue: 5,
      maxValue: 8,
      visibility: 'public'
    });

    const exported = service.exportCharacter({ campaignId, characterId });

    writeFileSync(
      exported.filePath,
      [
        'identity:',
        '  name: Tamsin Vale',
        '  archetype: Scout',
        'narrative:',
        '  origin: River watch',
        'mechanics:',
        '  core:',
        '    focus: awareness'
      ].join('\n'),
      'utf8'
    );

    service.reloadCharacter({
      campaignId,
      characterId
    });
    expect(advancementDerivedState.compile).toHaveBeenCalledTimes(2);
    expect(advancementDerivedState.upsert).toHaveBeenCalledTimes(2);
    expect(advancementDerivedState.compile).toHaveBeenLastCalledWith(
      expect.objectContaining({
        lookup: advancementLookup
      })
    );

    expect(repo.get(characterId)?.derivedCache).toEqual(
      expect.objectContaining({
        displayName: 'Tamsin Vale',
        summary: ['Scout', 'River watch'],
        caps: {
          focusCurrent: 5,
          focusMax: 8
        }
      })
    );
    expect(repo.get(characterId)?.derivedCache).not.toHaveProperty('retainedFlag');

    expect(resourceRepo.get({ kind: 'character', id: characterId }, 'focus')).toEqual(
      expect.objectContaining({
        currentValue: 5,
        maxValue: 8,
        visibility: 'public'
      })
    );
  }, 15000);

  it('preserves module-owned top-level resources and effects when the character schema allows them', () => {
    const dataDir = mkdtempSync(path.join(os.tmpdir(), 'codex-dm-characters-'));
    const db = createDatabase(path.join(dataDir, 'game.sqlite'));
    runMigrations(db);

    const campaigns = new SqliteCampaignRepository(db);
    const repo = new SqliteCharacterRepository(db);
    const resourceRepo = new SqliteRuntimeSubjectResourceRepository(db);
    const effectRepo = new SqliteRuntimeSubjectEffectRepository(db);
    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0'
    });
    const system = loadSystemModule(
      new URL('../../../../systems/example-fantasy/0.2.0/', import.meta.url),
      builtInAdvancementProviders
    );
    const advancementDerivedState = createAdvancementDerivedStateServiceStub({
      caps: {
        reserveSlots: 2
      }
    });
    const schemaPath = path.join(dataDir, 'static-state-character.yaml');

    writeFileSync(
      schemaPath,
      [
        'type: object',
        'required:',
        '  - identity',
        '  - narrative',
        '  - mechanics',
        '  - resources',
        '  - effects',
        'properties:',
        '  identity:',
        '    type: object',
        '    required:',
        '      - name',
        '      - archetype',
        '    properties:',
        '      name:',
        '        type: string',
        '      archetype:',
        '        type: string',
        '  narrative:',
        '    type: object',
        '    required:',
        '      - origin',
        '    properties:',
        '      origin:',
        '        type: string',
        '  mechanics:',
        '    type: object',
        '    required:',
        '      - core',
        '    properties:',
        '      core:',
        '        type: object',
        '        additionalProperties: true',
        '  resources:',
        '    type: object',
        '    additionalProperties: true',
        '  effects:',
        '    type: object',
        '    additionalProperties: true'
      ].join('\n'),
      'utf8'
    );

    const service = new CharacterService({
      dataDir,
      repo,
      transaction: createTransactionRunner(db),
      advancementDerivedStateLookup: advancementLookup,
      advancementDerivedStateService: advancementDerivedState.service,
      projectionService: new CharacterStateProjectionService({
        resourceRepo,
        effectRepo,
        resources: {
          resources: [],
          recoveries: []
        },
        effects: {
          effects: []
        }
      }),
      system: {
        ...system,
        character: {
          ...system.character,
          schemaPath
        }
      },
      validator: createCharacterSchemaValidator(schemaPath)
    });

    const persisted = service.persistCompletedDraft({
      campaignId,
      draft: {
        draftId: 'draft-1',
        sheet: {
          identity: { name: 'Nim', archetype: 'Archivist' },
          narrative: { origin: 'Lantern library' },
          mechanics: { core: { focus: 'memory' } },
          resources: { reserve_slots: 2 },
          effects: { favored_omen: 'northstar' }
        },
        currentStepId: null,
        completedStepIds: [],
        nextPrompt: null
      }
    });

    expect(repo.get(persisted.characterId)?.moduleSheet).toMatchObject({
      resources: { reserve_slots: 2 },
      effects: { favored_omen: 'northstar' }
    });
    expect(advancementDerivedState.compile).toHaveBeenCalledTimes(1);
    expect(advancementDerivedState.upsert).toHaveBeenCalledTimes(1);
    expect(repo.get(persisted.characterId)?.derivedCache).toEqual(
      expect.objectContaining({
        displayName: 'Nim',
        summary: ['Archivist', 'Lantern library'],
        caps: {
          reserveSlots: 2
        }
      })
    );
    expect(advancementDerivedState.compile).toHaveBeenCalledWith(
      expect.objectContaining({
        lookup: advancementLookup
      })
    );
  });

  it('revalidates owned collections before projection refresh on reload', () => {
    const dataDir = mkdtempSync(path.join(os.tmpdir(), 'codex-dm-characters-'));
    const db = createDatabase(path.join(dataDir, 'game.sqlite'));
    runMigrations(db);

    const campaigns = new SqliteCampaignRepository(db);
    const repo = new SqliteCharacterRepository(db);
    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0'
    });
    const system = loadSystemModule(
      new URL('../../../../systems/example-fantasy/0.2.0/', import.meta.url),
      builtInAdvancementProviders
    );
    let grantedPowerRefs = [{ kind: 'spell' as const, id: 'bless' }];
    const ownedRuntimeCollections = new OwnedRuntimeCollectionsService({
      ownedItems: new SqliteOwnedItemRepository(db),
      preparedPowers: new SqlitePreparedPowerRepository(db),
      listGrantedPowerRefs: () => grantedPowerRefs
    });
    const projectionService = {
      reconcileCharacterState: vi.fn((input: { character: { id: string }; trigger: string }) => {
        if (input.trigger === 'reloaded') {
          expect(
            ownedRuntimeCollections.listOwnedItems({ kind: 'character', id: input.character.id })
          ).toEqual([
            expect.objectContaining({
              location: 'carried'
            })
          ]);
          expect(
            ownedRuntimeCollections.listPowerState({ kind: 'character', id: input.character.id })
          ).toEqual({
            granted: [],
            prepared: []
          });
        }

        return {
          trigger: input.trigger as 'created' | 'imported' | 'reloaded' | 'startup',
          initializedResources: [],
          clampedResources: [],
          maxValueChangedResources: [],
          visibilityChangedResources: []
        };
      })
    };
    const service = new CharacterService({
      dataDir,
      repo,
      transaction: createTransactionRunner(db),
      projectionService,
      ownedRuntimeCollections,
      ownedRuntimeCollectionsLookup: {
        isItemAssignmentLegal: ({ character, item }) =>
          item.assignmentKey !== 'armor' ||
          Boolean(
            (character.moduleSheet.mechanics as { core?: Record<string, unknown> } | undefined)
              ?.core?.armorAllowed
          ),
        isPreparationLegal: ({ character, powerRef }) =>
          powerRef.id !== 'bless' ||
          Boolean(
            (character.moduleSheet.mechanics as { core?: Record<string, unknown> } | undefined)
              ?.core?.blessAllowed
          )
      },
      system,
      validator: createCharacterSchemaValidator(system.character.schemaPath)
    });

    const persisted = service.persistCompletedDraft({
      campaignId,
      draft: {
        draftId: 'draft-1',
        sheet: {
          identity: { name: 'Seren', archetype: 'Cleric' },
          narrative: { origin: 'Temple watch' },
          mechanics: {
            core: {
              focus: 'wisdom',
              armorAllowed: true,
              blessAllowed: true
            }
          }
        },
        currentStepId: null,
        completedStepIds: [],
        nextPrompt: null
      }
    });
    const characterId = persisted.characterId;
    const owner = { kind: 'character' as const, id: characterId };
    const armor = ownedRuntimeCollections.grantItem({
      owner,
      itemRef: { kind: 'item', id: 'chain_mail' },
      quantity: 1
    });

    ownedRuntimeCollections.setItemLocation({
      itemInstanceId: armor.id,
      location: 'equipped',
      assignmentKey: 'armor'
    });
    ownedRuntimeCollections.preparePower({
      owner,
      powerRef: { kind: 'spell', id: 'bless' }
    });

    const exported = service.exportCharacter({ campaignId, characterId });
    writeFileSync(
      exported.filePath,
      [
        'identity:',
        '  name: Seren',
        '  archetype: Cleric',
        'narrative:',
        '  origin: Temple watch',
        'mechanics:',
        '  core:',
        '    focus: wisdom'
      ].join('\n'),
      'utf8'
    );
    grantedPowerRefs = [];

    expect(service.reloadCharacter({ campaignId, characterId })).toEqual({
      reconciliation: {
        trigger: 'reloaded',
        initializedResources: [],
        clampedResources: [],
        maxValueChangedResources: [],
        visibilityChangedResources: []
      },
      collectionReconciliation: {
        illegalAssignments: [
          {
            itemInstanceId: armor.id,
            fromLocation: 'equipped',
            assignmentKey: 'armor'
          }
        ],
        removedPreparedPowers: [{ kind: 'spell', id: 'bless' }]
      }
    });

    expect(projectionService.reconcileCharacterState).toHaveBeenCalledTimes(2);
    expect(projectionService.reconcileCharacterState).toHaveBeenLastCalledWith(
      expect.objectContaining({
        character: expect.objectContaining({
          id: characterId
        }),
        trigger: 'reloaded'
      })
    );
    expect(repo.get(characterId)?.sheetVersion).toBe(2);
    expect(ownedRuntimeCollections.listOwnedItems(owner)).toEqual([
      expect.objectContaining({
        id: armor.id,
        location: 'carried'
      })
    ]);
    expect(ownedRuntimeCollections.listPowerState(owner)).toEqual({
      granted: [],
      prepared: []
    });
  });

  it('seeds canonical owned collections from dnd5e-basic starter sheets on import', () => {
    const dataDir = mkdtempSync(path.join(os.tmpdir(), 'codex-dm-characters-'));
    const db = createDatabase(path.join(dataDir, 'game.sqlite'));
    runMigrations(db);

    const campaigns = new SqliteCampaignRepository(db);
    const repo = new SqliteCharacterRepository(db);
    const derivedRepo = new SqliteCharacterDerivedStateRepository(db);
    const resourceRepo = new SqliteRuntimeSubjectResourceRepository(db);
    const effectRepo = new SqliteRuntimeSubjectEffectRepository(db);
    const campaignId = campaigns.create({
      name: 'Briarbridge',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0'
    });
    const system = loadSystemModule(
      new URL('../../../../systems/dnd5e-basic/1.0.0/', import.meta.url),
      builtInAdvancementProviders
    );
    const ownedRuntimeCollections = new OwnedRuntimeCollectionsService({
      ownedItems: new SqliteOwnedItemRepository(db),
      preparedPowers: new SqlitePreparedPowerRepository(db),
      listGrantedPowerRefs: (owner) =>
        derivedRepo
          .get(owner.id)
          ?.document.outputs.flatMap((output) =>
            output.kind === 'access_ref' ? [output.ref] : []
          ) ?? []
    });
    const service = new CharacterService({
      dataDir,
      repo,
      transaction: createTransactionRunner(db),
      projectionService: new CharacterStateProjectionService({
        resourceRepo,
        effectRepo,
        resources: system.resources,
        effects: system.effects
      }),
      advancementDerivedStateService: new AdvancementDerivedStateService({
        system,
        repo: derivedRepo,
        providers: builtInAdvancementProviders,
        now: () => '2026-04-24T00:00:00.000Z'
      }),
      advancementDerivedStateLookup: createDnd5eBasicLookup(),
      ownedRuntimeCollections,
      system,
      validator: createCharacterSchemaValidator(system.character.schemaPath)
    });

    const imported = service.importLibraryCharacter({
      campaignId,
      templateId: 'briarbridge-cleric'
    });
    const owner = { kind: 'character' as const, id: imported.characterId };

    expect(
      ownedRuntimeCollections
        .listOwnedItems(owner)
        .map((item) => ({
          itemRef: item.itemRef,
          location: item.location,
          assignmentKey: item.assignmentKey
        }))
        .sort((left, right) =>
          String(left.assignmentKey).localeCompare(String(right.assignmentKey))
        )
    ).toEqual([
      {
        itemRef: { kind: 'item', id: 'chain_shirt' },
        location: 'equipped',
        assignmentKey: 'armor'
      },
      {
        itemRef: { kind: 'item', id: 'shield' },
        location: 'equipped',
        assignmentKey: 'shield'
      },
      {
        itemRef: { kind: 'item', id: 'mace' },
        location: 'equipped',
        assignmentKey: 'weapon'
      }
    ]);
    expect(
      ownedRuntimeCollections
        .listPowerState(owner)
        .prepared.map((power) => power.powerRef)
        .sort((left, right) => left.id.localeCompare(right.id))
    ).toEqual([
      { kind: 'spell', id: 'aid' },
      { kind: 'spell', id: 'bless' },
      { kind: 'spell', id: 'cure_wounds' },
      { kind: 'spell', id: 'guiding_bolt' },
      { kind: 'spell', id: 'lesser_restoration' },
      { kind: 'spell', id: 'shield_of_faith' }
    ]);
  });

  it('refreshes dnd5e-basic derived mechanics from canonical owned collection mutations', () => {
    const dataDir = mkdtempSync(path.join(os.tmpdir(), 'codex-dm-characters-'));
    const db = createDatabase(path.join(dataDir, 'game.sqlite'));
    runMigrations(db);

    const campaigns = new SqliteCampaignRepository(db);
    const repo = new SqliteCharacterRepository(db);
    const derivedRepo = new SqliteCharacterDerivedStateRepository(db);
    const resourceRepo = new SqliteRuntimeSubjectResourceRepository(db);
    const effectRepo = new SqliteRuntimeSubjectEffectRepository(db);
    const campaignId = campaigns.create({
      name: 'Briarbridge',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0'
    });
    const system = loadSystemModule(
      new URL('../../../../systems/dnd5e-basic/1.0.0/', import.meta.url),
      builtInAdvancementProviders
    );
    const ownedRuntimeCollections = new OwnedRuntimeCollectionsService({
      ownedItems: new SqliteOwnedItemRepository(db),
      preparedPowers: new SqlitePreparedPowerRepository(db),
      listGrantedPowerRefs: (owner) =>
        derivedRepo
          .get(owner.id)
          ?.document.outputs.flatMap((output) =>
            output.kind === 'access_ref' ? [output.ref] : []
          ) ?? []
    });
    const service = new CharacterService({
      dataDir,
      repo,
      transaction: createTransactionRunner(db),
      projectionService: new CharacterStateProjectionService({
        resourceRepo,
        effectRepo,
        resources: system.resources,
        effects: system.effects
      }),
      advancementDerivedStateService: new AdvancementDerivedStateService({
        system,
        repo: derivedRepo,
        providers: builtInAdvancementProviders,
        now: () => '2026-04-24T00:00:00.000Z'
      }),
      advancementDerivedStateLookup: createDnd5eBasicLookup(),
      ownedRuntimeCollections,
      system,
      validator: createCharacterSchemaValidator(system.character.schemaPath)
    });
    const imported = service.importLibraryCharacter({
      campaignId,
      templateId: 'briarbridge-cleric'
    });
    const owner = { kind: 'character' as const, id: imported.characterId };
    const chainShirt = ownedRuntimeCollections
      .listOwnedItems(owner)
      .find((item) => item.itemRef.id === 'chain_shirt');

    expect(chainShirt).toBeDefined();
    ownedRuntimeCollections.setItemLocation({
      itemInstanceId: defined(chainShirt, 'chain shirt item').id,
      location: 'carried'
    });
    const chainMail = ownedRuntimeCollections.grantItem({
      owner,
      itemRef: { kind: 'item', id: 'chain_mail' },
      quantity: 1
    });
    ownedRuntimeCollections.setItemLocation({
      itemInstanceId: chainMail.id,
      location: 'equipped',
      assignmentKey: 'armor'
    });

    service.refreshCharacterProjection({
      campaignId,
      characterId: imported.characterId,
      trigger: 'runtime_collection_mutated'
    });

    expect(repo.get(imported.characterId)?.derivedCache).toEqual(
      expect.objectContaining({
        defense: expect.objectContaining({
          armorClass: 18
        })
      })
    );
  });

  it('rolls back character and runtime resource writes when reconciliation fails', () => {
    const dataDir = mkdtempSync(path.join(os.tmpdir(), 'codex-dm-characters-'));
    const db = createDatabase(path.join(dataDir, 'game.sqlite'));
    runMigrations(db);

    const campaigns = new SqliteCampaignRepository(db);
    const repo = new SqliteCharacterRepository(db);
    const resourceRepo = new SqliteRuntimeSubjectResourceRepository(db);
    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0'
    });
    const system = loadSystemModule(
      new URL('../../../../systems/example-fantasy/0.2.0/', import.meta.url),
      builtInAdvancementProviders
    );
    const service = new CharacterService({
      dataDir,
      repo,
      transaction: createTransactionRunner(db),
      projectionService: {
        reconcileCharacterState(input: { character: { id: string } }) {
          resourceRepo.upsert({
            subject: { kind: 'character', id: input.character.id },
            resourceId: 'focus',
            currentValue: 1,
            maxValue: 1,
            visibility: 'public'
          });

          throw new Error('reconciliation failed');
        }
      },
      system,
      validator: createCharacterSchemaValidator(system.character.schemaPath)
    });

    expect(() =>
      service.importLibraryCharacter({
        campaignId,
        templateId: 'apprentice-scout'
      })
    ).toThrow('reconciliation failed');

    expect(db.prepare('SELECT COUNT(*) AS count FROM runtime_characters').get()).toEqual({
      count: 0
    });
    expect(
      db.prepare('SELECT COUNT(*) AS count FROM runtime_subject_resource_states').get()
    ).toEqual({
      count: 0
    });
  });
});
