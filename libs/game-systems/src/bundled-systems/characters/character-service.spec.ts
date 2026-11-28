import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import YAML from 'yaml';
import { afterEach, describe, it, vi } from 'vitest';
import { defined, expect } from '@storywarden/shared/testing';
import type { CampaignContext, PackScopedRef } from '@storywarden/shared/domain';
import {
  AdvancementDerivedStateService,
  CharacterScope,
  CharacterService,
  CharacterStateProjectionService,
  OwnedRuntimeCollectionsService,
  type CharactersSystem,
  type CompiledCharacterDerivedState
} from '@storywarden/characters';
import {
  AdvancementGrantedPowers,
  charactersCampaign,
  FileSystemCharacterSchemas,
  FileSystemCharacterSheetFiles,
  OwnedCollectionLegality,
  DrizzleCharacterDerivedStateRepository,
  DrizzleCharacterRepository,
  DrizzleOwnedItemRepository,
  DrizzlePreparedPowerRepository,
  DrizzleRuntimeSubjectEffectRepository,
  DrizzleRuntimeSubjectResourceRepository,
  StaticCharacterRulesLookups,
  StaticCharactersSystemSource,
  type StaticCharacterRules
} from '@storywarden/characters/testing';
import { createDatabase, DatabaseOptions, runMigrations } from '@storywarden/core/database';
import { drizzleDatabaseOn, seedCampaign, transactionRunnerOn } from '@storywarden/core/testing';
import { BuiltInAdvancementProviders } from '../../infrastructure/built-in-advancement-providers';
import { loadSystemModule } from '../../infrastructure/system-module.loader';
import { builtInAdvancementProviders } from '../../testing/providers';

afterEach(() => {
  vi.useRealTimers();
});

/**
 * The character service and its collaborators on a database file in `dataDir`, which is also the
 * data directory of the sheet files, over the given system module, its rules lookups and the
 * built-in advancement providers. `listGrantedPowerRefs` replaces the powers granted from derived
 * state.
 */
function createCharacterService(input: {
  dataDir: string;
  system: CharactersSystem;
  rules?: StaticCharacterRules;
  listGrantedPowerRefs?: () => PackScopedRef[];
}) {
  const dataFile = path.join(input.dataDir, 'game.sqlite');
  const db = createDatabase(dataFile);
  runMigrations(db);

  const drizzle = drizzleDatabaseOn(db);
  const systems = new StaticCharactersSystemSource(input.system);
  const rulesLookups = new StaticCharacterRulesLookups(input.rules);
  const repo = new DrizzleCharacterRepository(drizzle);
  const derivedRepo = new DrizzleCharacterDerivedStateRepository(drizzle);
  const resourceRepo = new DrizzleRuntimeSubjectResourceRepository(drizzle);
  const effectRepo = new DrizzleRuntimeSubjectEffectRepository(drizzle);
  const advancementDerivedStateService = new AdvancementDerivedStateService(
    derivedRepo,
    new BuiltInAdvancementProviders(),
    systems
  );
  const projectionService = new CharacterStateProjectionService(resourceRepo, effectRepo, systems);
  const grantedPowers = new AdvancementGrantedPowers(advancementDerivedStateService);

  if (input.listGrantedPowerRefs) {
    vi.spyOn(grantedPowers, 'listGrantedPowerRefs').mockImplementation(input.listGrantedPowerRefs);
  }

  const ownedRuntimeCollections = new OwnedRuntimeCollectionsService(
    new DrizzleOwnedItemRepository(drizzle),
    new DrizzlePreparedPowerRepository(drizzle),
    grantedPowers,
    new OwnedCollectionLegality(new CharacterScope(repo), rulesLookups)
  );
  const service = new CharacterService(
    repo,
    transactionRunnerOn(db),
    projectionService,
    advancementDerivedStateService,
    ownedRuntimeCollections,
    systems,
    rulesLookups,
    new FileSystemCharacterSchemas(systems),
    new FileSystemCharacterSheetFiles(new DatabaseOptions(dataFile))
  );

  return {
    db,
    repo,
    resourceRepo,
    advancementDerivedStateService,
    projectionService,
    ownedRuntimeCollections,
    service
  };
}

/**
 * Stubs the derived-state service as enabled, compiling `derivedCacheView` for every sheet and
 * keeping nothing, and returns the spies on `compile` and `upsert`.
 */
function stubAdvancementDerivedState(
  service: AdvancementDerivedStateService,
  derivedCacheView: Record<string, unknown>
) {
  vi.spyOn(service, 'isEnabled').mockReturnValue(true);
  const compile = vi
    .spyOn(service, 'compile')
    .mockImplementation((_campaign, input): CompiledCharacterDerivedState => ({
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
    }));
  const upsert = vi.spyOn(service, 'upsert').mockImplementation(() => undefined);

  return { compile, upsert };
}

const dnd5eBasicPin: CampaignContext['system'] = {
  systemModuleId: 'dnd5e-basic',
  systemModuleVersion: '1.0.0'
};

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
    const system = loadSystemModule(
      new URL('../../../../../systems/example-fantasy/0.2.0/', import.meta.url),
      builtInAdvancementProviders
    );
    const { db, repo, resourceRepo, service } = createCharacterService({
      dataDir,
      system,
      rules: { advancementDerivedStateLookup: advancementLookup }
    });
    const campaignId = seedCampaign(db, {
      name: 'Ashfall',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0'
    });
    const campaign = charactersCampaign(campaignId);
    const stagedLibraryPath = path.join(
      defined(system.templates, 'example-fantasy templates').charactersRoot,
      'apprentice-scout.yaml'
    );

    const stagedLibraryCharacter: unknown = YAML.parse(readFileSync(stagedLibraryPath, 'utf8'));
    expect(stagedLibraryCharacter).not.toHaveProperty('resources');

    const imported = service.importLibraryCharacter(campaign, {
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

    expect(service.listSummaries(campaign)).toEqual([
      {
        id: imported.characterId,
        kind: 'player',
        displayName: 'Tamsin Vale',
        summary: ['Scout', 'Border watch apprentice'],
        sourceLibraryId: 'apprentice-scout'
      }
    ]);

    const exported = service.exportCharacter(campaign, {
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

    const reloaded = service.reloadCharacter(campaign, {
      characterId: imported.characterId
    });

    expect(reloaded).toEqual({
      reconciliation: {
        trigger: 'reloaded',
        initializedResources: [],
        clampedResources: [],
        maxValueChangedResources: [],
        visibilityChangedResources: []
      },
      collectionReconciliation: { illegalAssignments: [], removedPreparedPowers: [] }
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

    expect(service.listSummaries(campaign)[0]?.summary).toEqual(['Scout', 'River watch']);
  }, 15000);

  it('rebuilds derived cache from provider view and summary fields on reload for derived-cache-backed resources', () => {
    const dataDir = mkdtempSync(path.join(os.tmpdir(), 'codex-dm-characters-'));
    const loadedSystem = loadSystemModule(
      new URL('../../../../../systems/example-fantasy/0.2.0/', import.meta.url),
      builtInAdvancementProviders
    );
    const system: CharactersSystem = {
      ...loadedSystem,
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
    };
    const { db, repo, resourceRepo, advancementDerivedStateService, service } =
      createCharacterService({
        dataDir,
        system,
        rules: { advancementDerivedStateLookup: advancementLookup }
      });
    const campaignId = seedCampaign(db, {
      name: 'Ashfall',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0'
    });
    const campaign = charactersCampaign(campaignId);
    const advancementDerivedState = stubAdvancementDerivedState(advancementDerivedStateService, {
      caps: {
        focusCurrent: 5,
        focusMax: 8
      }
    });

    const imported = service.importLibraryCharacter(campaign, {
      templateId: 'apprentice-scout'
    });
    const characterId = imported.characterId;
    const importedRecord = repo.get(characterId);

    expect(importedRecord).not.toBeNull();
    expect(advancementDerivedState.compile).toHaveBeenCalledTimes(1);
    expect(advancementDerivedState.compile).toHaveBeenCalledWith(
      campaign,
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

    const exported = service.exportCharacter(campaign, { characterId });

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

    service.reloadCharacter(campaign, {
      characterId
    });
    expect(advancementDerivedState.compile).toHaveBeenCalledTimes(2);
    expect(advancementDerivedState.upsert).toHaveBeenCalledTimes(2);
    expect(advancementDerivedState.compile).toHaveBeenLastCalledWith(
      campaign,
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
    const loadedSystem = loadSystemModule(
      new URL('../../../../../systems/example-fantasy/0.2.0/', import.meta.url),
      builtInAdvancementProviders
    );
    const schemaPath = path.join(dataDir, 'static-state-character.yaml');
    const { db, repo, advancementDerivedStateService, service } = createCharacterService({
      dataDir,
      system: {
        ...loadedSystem,
        resources: {
          resources: [],
          recoveries: []
        },
        effects: {
          effects: []
        },
        character: {
          ...loadedSystem.character,
          schemaPath
        }
      },
      rules: { advancementDerivedStateLookup: advancementLookup }
    });
    const campaignId = seedCampaign(db, {
      name: 'Ashfall',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0'
    });
    const campaign = charactersCampaign(campaignId);
    const advancementDerivedState = stubAdvancementDerivedState(advancementDerivedStateService, {
      caps: {
        reserveSlots: 2
      }
    });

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

    const persisted = service.persistCompletedDraft(campaign, {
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
      campaign,
      expect.objectContaining({
        lookup: advancementLookup
      })
    );
  });

  it('revalidates owned collections before projection refresh on reload', () => {
    const dataDir = mkdtempSync(path.join(os.tmpdir(), 'codex-dm-characters-'));
    const system = loadSystemModule(
      new URL('../../../../../systems/example-fantasy/0.2.0/', import.meta.url),
      builtInAdvancementProviders
    );
    let grantedPowerRefs: PackScopedRef[] = [{ kind: 'spell', id: 'bless' }];
    const { db, repo, projectionService, ownedRuntimeCollections, service } =
      createCharacterService({
        dataDir,
        system,
        listGrantedPowerRefs: () => grantedPowerRefs,
        rules: {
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
          }
        }
      });
    const campaignId = seedCampaign(db, {
      name: 'Ashfall',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0'
    });
    const campaign = charactersCampaign(campaignId);
    const reconcileCharacterState = vi
      .spyOn(projectionService, 'reconcileCharacterState')
      .mockImplementation((_campaign, input) => {
        if (input.trigger === 'reloaded') {
          expect(
            ownedRuntimeCollections.listOwnedItems({ kind: 'character', id: input.character.id })
          ).toEqual([
            expect.objectContaining({
              location: 'carried'
            })
          ]);
          expect(
            ownedRuntimeCollections.listPowerState(campaign, {
              kind: 'character',
              id: input.character.id
            })
          ).toEqual({
            granted: [],
            prepared: []
          });
        }

        return {
          trigger: input.trigger,
          initializedResources: [],
          clampedResources: [],
          maxValueChangedResources: [],
          visibilityChangedResources: []
        };
      });

    const persisted = service.persistCompletedDraft(campaign, {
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

    ownedRuntimeCollections.setItemLocation(campaign, {
      itemInstanceId: armor.id,
      location: 'equipped',
      assignmentKey: 'armor'
    });
    ownedRuntimeCollections.preparePower(campaign, {
      owner,
      powerRef: { kind: 'spell', id: 'bless' }
    });

    const exported = service.exportCharacter(campaign, { characterId });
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

    expect(service.reloadCharacter(campaign, { characterId })).toEqual({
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

    expect(reconcileCharacterState).toHaveBeenCalledTimes(2);
    expect(reconcileCharacterState).toHaveBeenLastCalledWith(
      campaign,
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
    expect(ownedRuntimeCollections.listPowerState(campaign, owner)).toEqual({
      granted: [],
      prepared: []
    });
  });

  it('seeds canonical owned collections from dnd5e-basic starter sheets on import', () => {
    const dataDir = mkdtempSync(path.join(os.tmpdir(), 'codex-dm-characters-'));
    const system = loadSystemModule(
      new URL('../../../../../systems/dnd5e-basic/1.0.0/', import.meta.url),
      builtInAdvancementProviders
    );
    const { db, ownedRuntimeCollections, service } = createCharacterService({
      dataDir,
      system,
      rules: { advancementDerivedStateLookup: createDnd5eBasicLookup() }
    });
    const campaignId = seedCampaign(db, {
      name: 'Briarbridge',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0'
    });
    const campaign = charactersCampaign(campaignId, { system: dnd5eBasicPin });

    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-04-24T00:00:00.000Z'));

    const imported = service.importLibraryCharacter(campaign, {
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
        .listPowerState(campaign, owner)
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
    const system = loadSystemModule(
      new URL('../../../../../systems/dnd5e-basic/1.0.0/', import.meta.url),
      builtInAdvancementProviders
    );
    const { db, repo, ownedRuntimeCollections, service } = createCharacterService({
      dataDir,
      system,
      rules: { advancementDerivedStateLookup: createDnd5eBasicLookup() }
    });
    const campaignId = seedCampaign(db, {
      name: 'Briarbridge',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0'
    });
    const campaign = charactersCampaign(campaignId, { system: dnd5eBasicPin });

    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-04-24T00:00:00.000Z'));
    const imported = service.importLibraryCharacter(campaign, {
      templateId: 'briarbridge-cleric'
    });
    const owner = { kind: 'character' as const, id: imported.characterId };
    const chainShirt = ownedRuntimeCollections
      .listOwnedItems(owner)
      .find((item) => item.itemRef.id === 'chain_shirt');

    expect(chainShirt).toBeDefined();
    ownedRuntimeCollections.setItemLocation(campaign, {
      itemInstanceId: defined(chainShirt, 'chain shirt item').id,
      location: 'carried'
    });
    const chainMail = ownedRuntimeCollections.grantItem({
      owner,
      itemRef: { kind: 'item', id: 'chain_mail' },
      quantity: 1
    });
    ownedRuntimeCollections.setItemLocation(campaign, {
      itemInstanceId: chainMail.id,
      location: 'equipped',
      assignmentKey: 'armor'
    });

    service.refreshCharacterProjection(campaign, {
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
    const system = loadSystemModule(
      new URL('../../../../../systems/example-fantasy/0.2.0/', import.meta.url),
      builtInAdvancementProviders
    );
    const { db, resourceRepo, projectionService, service } = createCharacterService({
      dataDir,
      system
    });
    const campaignId = seedCampaign(db, {
      name: 'Ashfall',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0'
    });

    vi.spyOn(projectionService, 'reconcileCharacterState').mockImplementation(
      (_campaign, input) => {
        resourceRepo.upsert({
          subject: { kind: 'character', id: input.character.id },
          resourceId: 'focus',
          currentValue: 1,
          maxValue: 1,
          visibility: 'public'
        });

        throw new Error('reconciliation failed');
      }
    );

    expect(() =>
      service.importLibraryCharacter(charactersCampaign(campaignId), {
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
