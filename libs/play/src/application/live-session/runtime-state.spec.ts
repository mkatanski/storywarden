import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import { z } from 'zod';
import { expect } from '../../support/expect.js';
import { createLiveSession } from '#use-cases/bootstrap.js';
import { parseMcpServerArgs } from '#use-cases/tool-server/launch.js';
import { openSessionToolRegistry } from '#use-cases/tool-server/session-tool-registry.js';
import { createDatabase, runMigrations } from '#infra/db/database.js';
import { buildDefaultCampaignPolicyFileContents } from '#domains/campaign/policy/default-policy.js';
import { SqliteCadenceStateRepository } from '#domains/cadence/cadence-state-repository.js';
import { SqliteCampaignRepository } from '#domains/campaign/campaign-repository.js';
import { SqliteCharacterDerivedStateRepository } from '#domains/actors/advancement/character-derived-state-repository.js';
import { SqliteCharacterRepository } from '#domains/actors/characters/character-repository.js';
import { SqliteEncounterEntityRepository } from '#domains/actors/encounter-entities/encounter-entity-repository.js';
import { SqliteRuntimeSubjectEffectRepository } from '#domains/actors/state/runtime-subject-effect-repository.js';
import { SqliteRuntimeSubjectResourceRepository } from '#domains/actors/state/runtime-subject-resource-repository.js';
import { createScriptedAgentRuntime } from '../../support/scripted-agent-runtime.js';
import {
  createCapabilityEnabledSystem,
  createSpellGrantLookup
} from '../../support/capability-enabled-system.js';
import { cleanupTempDirs, createTempDir } from './support.js';
import { testAppPaths } from '../../support/app-paths.js';

afterEach(cleanupTempDirs);

const appliedEffectSchema = z.looseObject({ effectStateId: z.string() });
const effectExpirySchema = z.looseObject({
  expiringEffectIds: z.array(z.string()),
  durationUpdates: z.array(z.looseObject({ effectStateId: z.string() }))
});
const recoveryResultSchema = z.looseObject({
  resourceChanges: z.array(z.looseObject({ after: z.looseObject({ currentValue: z.number() }) }))
});
const ownedItemSchema = z.looseObject({ id: z.string() });
const encounterEntitySchema = z.looseObject({ id: z.string(), displayName: z.string() });

describe('createLiveSession', () => {
  it('routes runtime resource, effect, expiry, and recovery tools through the live session and keeps hidden changes in /audit', async () => {
    const dataDir = await createTempDir();
    const scripted = createScriptedAgentRuntime();

    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      { ...testAppPaths, agentRuntime: scripted.runtime }
    );

    const { characterId } = session.characters.importTemplate('apprentice-scout');
    expect(characterId).toBeTruthy();

    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    db.prepare(
      `UPDATE runtime_subject_resource_states
       SET visibility = 'gm_hidden'
       WHERE subject_kind = 'character' AND subject_id = ? AND resource_id = 'stamina'`
    ).run(characterId);

    scripted.queueRuns(async ({ callTool }) => {
      await callTool('get_character_runtime_state', { characterId });
      await callTool('spend_resource', {
        characterId,
        resourceId: 'stamina',
        amount: 2,
        reasonCode: 'ability_used'
      });
      await callTool('restore_resource', {
        characterId,
        resourceId: 'stamina',
        amount: 1,
        reasonCode: 'catch_breath'
      });
      await callTool('set_resource_value', {
        characterId,
        resourceId: 'stamina',
        value: 3,
        reasonCode: 'gm_adjustment'
      });
      await callTool('apply_effect', {
        characterId,
        effectId: 'watchful_focus',
        reasonCode: 'ability_used',
        state: { source: 'test' }
      });

      const expiry = effectExpirySchema.parse(
        await callTool('evaluate_effect_expiry', {
          characterId,
          context: {
            kind: 'step_advanced',
            counter: 'round',
            amount: 10
          }
        })
      );

      await callTool('expire_effects', {
        effectStateIds: expiry.expiringEffectIds,
        durationUpdates: expiry.durationUpdates,
        reasonCode: 'duration_elapsed'
      });

      const secondEffect = appliedEffectSchema.parse(
        await callTool('apply_effect', {
          characterId,
          effectId: 'watchful_focus',
          reasonCode: 'ability_used'
        })
      );

      await callTool('remove_effect', {
        effectStateId: secondEffect.effectStateId,
        reasonCode: 'effect_removed'
      });
      await callTool('apply_recovery', {
        characterId,
        recoveryId: 'breather',
        context: {
          elapsed: {
            unit: 'minute',
            amount: 10
          },
          interrupted: false
        },
        reasonCode: 'short_rest'
      });

      return 'Runtime tools executed';
    });

    await expect(session.runGmTurn('Run runtime tools.')).resolves.toEqual({
      text: 'Runtime tools executed'
    });

    const [appliedEffectStateId, secondEffectStateId] = scripted.toolCalls
      .filter((call) => call.name === 'apply_effect')
      .map((call) => appliedEffectSchema.parse(call.result).effectStateId);
    const recovery = recoveryResultSchema.parse(
      scripted.toolCalls.find((call) => call.name === 'apply_recovery')?.result
    );

    expect(appliedEffectStateId).toEqual(expect.any(String));
    expect(scripted.toolCalls.map(({ name, result }) => ({ name, result }))).toMatchObject([
      {
        name: 'get_character_runtime_state',
        result: {
          subject: { kind: 'character', id: characterId },
          resources: [
            {
              resourceId: 'stamina',
              currentValue: 6,
              maxValue: 6
            }
          ],
          effects: []
        }
      },
      { name: 'spend_resource', result: { after: { currentValue: 4 } } },
      { name: 'restore_resource', result: { after: { currentValue: 5 } } },
      { name: 'set_resource_value', result: { after: { currentValue: 3 } } },
      { name: 'apply_effect', result: { effectStateId: appliedEffectStateId } },
      {
        name: 'evaluate_effect_expiry',
        result: { expiringEffectIds: [appliedEffectStateId], durationUpdates: [] }
      },
      { name: 'expire_effects', result: { expiredEffectIds: [appliedEffectStateId] } },
      { name: 'apply_effect', result: { effectStateId: secondEffectStateId } },
      { name: 'remove_effect', result: { effectStateId: secondEffectStateId } },
      { name: 'apply_recovery' }
    ]);
    expect(recovery.resourceChanges[0]?.after.currentValue).toBe(6);

    const runtimeEvents = session
      .listEvents(100)
      .filter((event) =>
        [
          'resource_state_changed',
          'effect_state_changed',
          'effects_expired',
          'recovery_applied'
        ].includes(event.kind)
      );

    expect(runtimeEvents.map((event) => event.kind)).toEqual(
      expect.arrayContaining([
        'resource_state_changed',
        'effect_state_changed',
        'effects_expired',
        'recovery_applied'
      ])
    );
    expect(runtimeEvents.filter((event) => event.kind === 'resource_state_changed')).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          visibility: 'gm_hidden',
          payload: expect.objectContaining({
            subject: { kind: 'character', id: characterId },
            resourceId: 'stamina'
          })
        })
      ])
    );
    expect(runtimeEvents).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'resource_state_changed',
          turnId: expect.any(String),
          policyVersionId: 1
        }),
        expect.objectContaining({
          kind: 'effect_state_changed',
          turnId: expect.any(String),
          policyVersionId: 1
        }),
        expect.objectContaining({
          kind: 'effects_expired',
          turnId: expect.any(String),
          policyVersionId: 1
        }),
        expect.objectContaining({
          kind: 'recovery_applied',
          turnId: expect.any(String),
          policyVersionId: 1
        })
      ])
    );

    const turnIds = new Set(runtimeEvents.map((event) => event.turnId));
    expect(turnIds.size).toBe(1);

    expect(session.getAudit()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'resource_state_changed',
          visibility: 'gm_hidden'
        })
      ])
    );
  });

  it('derives granted power access for collection tools from advancement outputs in live sessions', async () => {
    const dataDir = await createTempDir();
    const dataFile = path.join(dataDir, 'codex-dm.sqlite');
    const db = createDatabase(dataFile);
    runMigrations(db);

    const campaigns = new SqliteCampaignRepository(db);
    const characters = new SqliteCharacterRepository(db);
    const campaignId = 'campaign-derived-state';
    const systemsRoot = path.join(dataDir, 'systems');
    const { systemId, systemVersion } = await createCapabilityEnabledSystem(systemsRoot);
    const characterId = 'pc_cleric_1';

    campaigns.ensure({
      id: campaignId,
      name: 'Derived State Campaign',
      playMode: 'solo',
      systemModuleId: systemId,
      systemModuleVersion: systemVersion,
      locale: 'en',
      activePolicyVersion: 1
    });
    await fs.mkdir(path.join(dataDir, 'campaigns', campaignId, 'policy'), {
      recursive: true
    });
    await fs.writeFile(
      path.join(dataDir, 'campaigns', campaignId, 'policy', 'policy.v1.yaml'),
      buildDefaultCampaignPolicyFileContents({
        locale: 'en',
        version: 1
      }),
      'utf8'
    );

    characters.upsert({
      id: characterId,
      campaignId,
      systemModuleId: systemId,
      systemModuleVersion: systemVersion,
      kind: 'player',
      sheetVersion: 1,
      moduleSheet: {
        identity: {
          name: 'Seren',
          archetype: 'Cleric'
        },
        mechanics: {
          advancement: {
            tracks: [
              {
                trackId: 'class_progression',
                rank: 1,
                selections: [],
                breakpointIds: []
              }
            ]
          }
        }
      },
      derivedCache: {
        displayName: 'Seren',
        summary: ['Cleric']
      }
    });

    const scripted = createScriptedAgentRuntime();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        ...testAppPaths,
        campaignId,
        systemsRoot,
        advancementDerivedStateLookup: createSpellGrantLookup('bless'),
        agentRuntime: scripted.runtime
      }
    );

    scripted.queueRuns({
      toolCalls: [
        {
          name: 'list_power_state',
          arguments: { owner: { kind: 'character', id: characterId } }
        },
        {
          name: 'prepare_power',
          arguments: {
            owner: { kind: 'character', id: characterId },
            powerRef: { kind: 'spell', id: 'bless' }
          }
        },
        {
          name: 'list_power_state',
          arguments: { owner: { kind: 'character', id: characterId } }
        }
      ],
      reply: 'prepared'
    });

    await expect(session.runGmTurn('Prepare Bless.')).resolves.toEqual({
      text: 'prepared'
    });
    // The MCP server process, the GM's other way to the tools, serves the temporary module too.
    const mcpArgs = scripted.sessions[0]?.toolAccess.mcpStdio?.args ?? [];
    const mcpRegistry = openSessionToolRegistry(
      parseMcpServerArgs(mcpArgs.slice(mcpArgs.indexOf('--stdio')))
    );
    await expect(
      mcpRegistry.execute('get_compendium_entry', { kind: 'creature', idOrName: 'Wolf' })
    ).resolves.toMatchObject({ entry: { kind: 'creature', id: 'wolf' } });
    expect(scripted.toolCalls.map((call) => call.result)).toEqual([
      {
        granted: [
          {
            owner: { kind: 'character', id: characterId },
            powerRef: { kind: 'spell', id: 'bless' },
            source: 'lookup'
          }
        ],
        prepared: []
      },
      {
        owner: { kind: 'character', id: characterId },
        powerRef: { kind: 'spell', id: 'bless' },
        preparedAt: expect.any(String)
      },
      {
        granted: [
          {
            owner: { kind: 'character', id: characterId },
            powerRef: { kind: 'spell', id: 'bless' },
            source: 'lookup'
          }
        ],
        prepared: [
          {
            owner: { kind: 'character', id: characterId },
            powerRef: { kind: 'spell', id: 'bless' },
            preparedAt: expect.any(String)
          }
        ]
      }
    ]);
    expect(session.listEvents(20)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'power_prepared',
          payload: expect.objectContaining({
            owner: { kind: 'character', id: characterId },
            powerRef: { kind: 'spell', id: 'bless' }
          })
        })
      ])
    );
  });

  it('refreshes dnd5e derived mechanics from owned collection mutations in live sessions', async () => {
    const dataDir = await createTempDir();
    const dataFile = path.join(dataDir, 'codex-dm.sqlite');
    const db = createDatabase(dataFile);
    runMigrations(db);

    const campaigns = new SqliteCampaignRepository(db);
    const characters = new SqliteCharacterRepository(db);
    const derivedState = new SqliteCharacterDerivedStateRepository(db);
    const campaignId = 'campaign-dnd-owned-refresh';
    const characterId = 'pc_cleric_1';

    campaigns.ensure({
      id: campaignId,
      name: 'D&D Owned Refresh',
      playMode: 'solo',
      systemModuleId: 'dnd5e-basic',
      systemModuleVersion: '1.0.0',
      locale: 'en',
      activePolicyVersion: 1
    });
    await fs.mkdir(path.join(dataDir, 'campaigns', campaignId, 'policy'), {
      recursive: true
    });
    await fs.writeFile(
      path.join(dataDir, 'campaigns', campaignId, 'policy', 'policy.v1.yaml'),
      buildDefaultCampaignPolicyFileContents({
        locale: 'en',
        version: 1
      }),
      'utf8'
    );
    characters.upsert({
      id: characterId,
      campaignId,
      systemModuleId: 'dnd5e-basic',
      systemModuleVersion: '1.0.0',
      kind: 'player',
      sheetVersion: 1,
      moduleSheet: {
        identity: {
          name: 'Elian',
          className: 'Cleric',
          species: 'Dwarf',
          background: 'Acolyte'
        },
        mechanics: {
          level: 3,
          advancement: {
            tracks: [
              {
                trackId: 'class_progression',
                rank: 3,
                selections: [{ kind: 'subclass', id: 'life_domain' }],
                breakpointIds: []
              }
            ]
          },
          abilities: {
            strength: 14,
            dexterity: 8,
            constitution: 14,
            intelligence: 10,
            wisdom: 17,
            charisma: 12
          },
          equipped: {
            armor: 'chain_shirt',
            shield: null,
            weapons: ['mace']
          },
          preparedSpells: ['bless']
        }
      },
      derivedCache: {
        displayName: 'Elian',
        summary: ['Cleric'],
        defense: {
          armorClass: 12
        }
      }
    });
    derivedState.upsert({
      characterId,
      advancementState: {
        tracks: []
      },
      document: {
        providerId: 'dnd5e_srd_v1',
        providerVersion: '1',
        sourceSheetVersion: 1,
        compiledAt: '2026-04-24T12:00:00.000Z',
        outputs: [
          {
            kind: 'access_ref',
            id: 'prepared_spell',
            ref: { kind: 'spell', id: 'bless' }
          }
        ]
      }
    });

    const scripted = createScriptedAgentRuntime();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        ...testAppPaths,
        campaignId,
        advancementDerivedStateLookup: createSpellGrantLookup('bless'),
        agentRuntime: scripted.runtime
      }
    );

    scripted.queueRuns(async ({ callTool }) => {
      const item = ownedItemSchema.parse(
        await callTool('grant_owned_item', {
          owner: { kind: 'character', id: characterId },
          itemRef: { kind: 'item', id: 'chain_mail' },
          quantity: 1
        })
      );

      await callTool('set_owned_item_location', {
        itemInstanceId: item.id,
        location: 'equipped',
        assignmentKey: 'armor'
      });

      return 'equipped';
    });

    await expect(session.runGmTurn('Equip the chain mail.')).resolves.toEqual({
      text: 'equipped'
    });
    expect(characters.get(characterId)?.derivedCache).toEqual(
      expect.objectContaining({
        defense: expect.objectContaining({
          armorClass: 16
        })
      })
    );
  });

  it('keeps owned collections stable while encounter entities are instantiated and removed in live sessions', async () => {
    const dataDir = await createTempDir();
    const dataFile = path.join(dataDir, 'codex-dm.sqlite');
    const db = createDatabase(dataFile);
    runMigrations(db);

    const campaigns = new SqliteCampaignRepository(db);
    const cadenceState = new SqliteCadenceStateRepository(db);
    const characters = new SqliteCharacterRepository(db);
    const derivedState = new SqliteCharacterDerivedStateRepository(db);
    const entities = new SqliteEncounterEntityRepository(db);
    const resources = new SqliteRuntimeSubjectResourceRepository(db);
    const effects = new SqliteRuntimeSubjectEffectRepository(db);
    const campaignId = 'campaign-derived-state';
    const systemsRoot = path.join(dataDir, 'systems');
    const { systemId, systemVersion } = await createCapabilityEnabledSystem(systemsRoot);
    const characterId = 'pc_cleric_1';
    let entityId = '';

    campaigns.ensure({
      id: campaignId,
      name: 'Derived State Campaign',
      playMode: 'solo',
      systemModuleId: systemId,
      systemModuleVersion: systemVersion,
      locale: 'en',
      activePolicyVersion: 1
    });
    await fs.mkdir(path.join(dataDir, 'campaigns', campaignId, 'policy'), {
      recursive: true
    });
    await fs.writeFile(
      path.join(dataDir, 'campaigns', campaignId, 'policy', 'policy.v1.yaml'),
      buildDefaultCampaignPolicyFileContents({
        locale: 'en',
        version: 1
      }),
      'utf8'
    );

    characters.upsert({
      id: characterId,
      campaignId,
      systemModuleId: systemId,
      systemModuleVersion: systemVersion,
      kind: 'player',
      sheetVersion: 1,
      moduleSheet: {
        identity: {
          name: 'Seren',
          archetype: 'Cleric'
        },
        narrative: {
          origin: 'Temple watch'
        },
        mechanics: {
          advancement: {
            tracks: []
          }
        }
      },
      derivedCache: {
        displayName: 'Seren',
        summary: ['Cleric']
      }
    });
    derivedState.upsert({
      characterId,
      advancementState: {
        tracks: []
      },
      document: {
        providerId: 'dnd5e_srd_v1',
        providerVersion: '1',
        sourceSheetVersion: 1,
        compiledAt: '2026-04-22T12:00:00.000Z',
        outputs: [
          {
            kind: 'access_ref',
            id: 'prepared_spell',
            ref: { kind: 'spell', id: 'bless' }
          }
        ]
      }
    });

    const scripted = createScriptedAgentRuntime();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        ...testAppPaths,
        campaignId,
        systemsRoot,
        advancementDerivedStateLookup: createSpellGrantLookup('bless'),
        agentRuntime: scripted.runtime
      }
    );

    scripted.queueRuns(async ({ callTool }) => {
      const item = ownedItemSchema.parse(
        await callTool('grant_owned_item', {
          owner: { kind: 'character', id: characterId },
          itemRef: { kind: 'item', id: 'mace' },
          quantity: 1
        })
      );

      await callTool('set_owned_item_location', {
        itemInstanceId: item.id,
        location: 'assigned',
        assignmentKey: 'main_hand'
      });
      await callTool('prepare_power', {
        owner: { kind: 'character', id: characterId },
        powerRef: { kind: 'spell', id: 'bless' }
      });
      await callTool('start_combat', {
        encounterId: 'enc_1',
        counterKey: 'round',
        combatants: [
          {
            combatantId: characterId,
            displayName: 'Seren',
            subject: { kind: 'character', id: characterId },
            sideKey: 'party'
          }
        ],
        initiativeOrder: [{ combatantId: characterId, rank: 1, score: 14 }],
        activeCombatantId: characterId
      });

      const entity = encounterEntitySchema.parse(
        await callTool('instantiate_encounter_entity', {
          encounterId: 'enc_1',
          blueprintRef: { kind: 'creature', id: 'wolf' },
          displayNameOverride: 'Hungry Wolf',
          sideKey: 'foes'
        })
      );
      entityId = entity.id;

      await callTool('add_combatant', {
        encounterId: 'enc_1',
        combatantId: entity.id,
        displayName: entity.displayName,
        subject: { kind: 'encounter_entity', id: entity.id },
        sideKey: 'foes'
      });

      resources.upsert({
        subject: { kind: 'encounter_entity', id: entity.id },
        resourceId: 'hp',
        currentValue: 11,
        maxValue: 11,
        visibility: 'public'
      });
      effects.create({
        id: 'fx_wolf_1',
        subject: { kind: 'encounter_entity', id: entity.id },
        effectId: 'pack_tactics',
        status: 'active',
        visibility: 'public',
        durationJson: JSON.stringify({ kind: 'indefinite' }),
        stateJson: '{}',
        appliedAt: '2026-04-22T12:10:00.000Z'
      });

      await callTool('remove_encounter_entity', {
        entityId: entity.id,
        reasonCode: 'fled'
      });

      return 'runtime ok';
    });

    await expect(session.runGmTurn('Run runtime proof.')).resolves.toEqual({
      text: 'runtime ok'
    });
    expect(entityId).toBeTruthy();
    expect(
      db
        .prepare(
          `SELECT location, assignment_key AS assignmentKey
           FROM owned_item_instances
           WHERE owner_kind = 'character' AND owner_id = ?`
        )
        .get(characterId)
    ).toEqual({
      location: 'assigned',
      assignmentKey: 'main_hand'
    });
    expect(
      db
        .prepare(
          `SELECT power_ref_id AS powerRefId
           FROM prepared_power_states
           WHERE owner_kind = 'character' AND owner_id = ?`
        )
        .get(characterId)
    ).toEqual({
      powerRefId: 'bless'
    });
    expect(entities.get(entityId)).toMatchObject({
      id: entityId,
      status: 'removed'
    });
    expect(resources.listBySubject({ kind: 'encounter_entity', id: entityId })).toEqual([]);
    expect(effects.listActiveBySubject({ kind: 'encounter_entity', id: entityId })).toEqual([]);
    expect(cadenceState.listEncounterCombatants('enc_1')).toEqual([
      expect.objectContaining({
        combatantId: characterId,
        subject: { kind: 'character', id: characterId }
      })
    ]);
  });
});
