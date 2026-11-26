import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import { expect } from '../../support/expect.js';
import { createLiveSession } from '../../../src/app/bootstrap.js';
import { createDatabase, runMigrations } from '../../../src/db/database.js';
import { buildDefaultCampaignPolicyFileContents } from '../../../src/policy/default-policy.js';
import { createCadenceStateRepository } from '../../../src/db/repositories/cadence-state-repository.js';
import { createCampaignRepository } from '../../../src/db/repositories/campaign-repository.js';
import { createCharacterDerivedStateRepository } from '../../../src/db/repositories/character-derived-state-repository.js';
import { createCharacterRepository } from '../../../src/db/repositories/character-repository.js';
import { createEncounterEntityRepository } from '../../../src/db/repositories/encounter-entity-repository.js';
import { createRuntimeSubjectEffectRepository } from '../../../src/db/repositories/runtime-subject-effect-repository.js';
import { createRuntimeSubjectResourceRepository } from '../../../src/db/repositories/runtime-subject-resource-repository.js';
import {
  cleanupTempDirs,
  createTempDir,
  createCapabilityEnabledRepoSystem,
  createSpellGrantLookup
} from './support.js';

afterEach(cleanupTempDirs);

describe('createLiveSession', () => {
  it('routes runtime resource, effect, expiry, and recovery tools through the live session and keeps hidden changes in /audit', async () => {
    const dataDir = await createTempDir();
    let characterId = '';

    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: async (_input, _context, helpers) => {
          const runtimeState = (await helpers.registry.execute('get_character_runtime_state', {
            characterId
          })) as {
            subject: { kind: string; id: string };
            resources: Array<{ resourceId: string; currentValue: number; maxValue: number }>;
            effects: Array<{ id: string }>;
          };

          expect(runtimeState).toMatchObject({
            subject: { kind: 'character', id: characterId },
            resources: [
              {
                resourceId: 'stamina',
                currentValue: 6,
                maxValue: 6
              }
            ],
            effects: []
          });

          const spent = (await helpers.registry.execute('spend_resource', {
            characterId,
            resourceId: 'stamina',
            amount: 2,
            reasonCode: 'ability_used'
          })) as {
            after: { currentValue: number };
          };
          expect(spent.after.currentValue).toBe(4);

          const restored = (await helpers.registry.execute('restore_resource', {
            characterId,
            resourceId: 'stamina',
            amount: 1,
            reasonCode: 'catch_breath'
          })) as {
            after: { currentValue: number };
          };
          expect(restored.after.currentValue).toBe(5);

          const set = (await helpers.registry.execute('set_resource_value', {
            characterId,
            resourceId: 'stamina',
            value: 3,
            reasonCode: 'gm_adjustment'
          })) as {
            after: { currentValue: number };
          };
          expect(set.after.currentValue).toBe(3);

          const applied = (await helpers.registry.execute('apply_effect', {
            characterId,
            effectId: 'watchful_focus',
            reasonCode: 'ability_used',
            state: { source: 'test' }
          })) as {
            effectStateId: string;
          };
          expect(applied.effectStateId).toEqual(expect.any(String));

          const expiry = (await helpers.registry.execute('evaluate_effect_expiry', {
            characterId,
            context: {
              kind: 'step_advanced',
              counter: 'round',
              amount: 10
            }
          })) as {
            expiringEffectIds: string[];
            durationUpdates: Array<{ effectStateId: string }>;
          };
          expect(expiry.expiringEffectIds).toEqual([applied.effectStateId]);
          expect(expiry.durationUpdates).toEqual([]);

          const expired = (await helpers.registry.execute('expire_effects', {
            effectStateIds: expiry.expiringEffectIds,
            durationUpdates: expiry.durationUpdates,
            reasonCode: 'duration_elapsed'
          })) as {
            expiredEffectIds: string[];
          };
          expect(expired.expiredEffectIds).toEqual([applied.effectStateId]);

          const secondEffect = (await helpers.registry.execute('apply_effect', {
            characterId,
            effectId: 'watchful_focus',
            reasonCode: 'ability_used'
          })) as {
            effectStateId: string;
          };

          const removed = (await helpers.registry.execute('remove_effect', {
            effectStateId: secondEffect.effectStateId,
            reasonCode: 'effect_removed'
          })) as {
            effectStateId: string;
          };
          expect(removed.effectStateId).toBe(secondEffect.effectStateId);

          const recovery = (await helpers.registry.execute('apply_recovery', {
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
          })) as {
            resourceChanges: Array<{ after: { currentValue: number } }>;
          };
          expect(recovery.resourceChanges[0]?.after.currentValue).toBe(6);

          return 'Runtime tools executed';
        }
      }
    );

    const importResult = await session.handleInput('/character import apprentice-scout');
    characterId = importResult.output.split(': ').at(-1) ?? '';
    expect(characterId).toBeTruthy();

    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    db.prepare(
      `UPDATE runtime_subject_resource_states
       SET visibility = 'gm_hidden'
       WHERE subject_kind = 'character' AND subject_id = ? AND resource_id = 'stamina'`
    ).run(characterId);

    await expect(session.handleInput('Run runtime tools.')).resolves.toEqual({
      output: 'Runtime tools executed'
    });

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

    const auditResult = await session.handleInput('/audit');
    expect(auditResult.output).toContain('"kind": "resource_state_changed"');
    expect(auditResult.output).toContain('"visibility": "gm_hidden"');
  });

  it('derives granted power access for collection tools from advancement outputs in live sessions', async () => {
    const dataDir = await createTempDir();
    const dataFile = path.join(dataDir, 'codex-dm.sqlite');
    const db = createDatabase(dataFile);
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const characters = createCharacterRepository(db);
    const campaignId = 'campaign-derived-state';
    const { systemId, systemVersion } = await createCapabilityEnabledRepoSystem();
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

    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        campaignId,
        advancementDerivedStateLookup: createSpellGrantLookup('bless'),
        runNarration: async (_input, _context, helpers) => {
          await expect(
            helpers.registry.execute('list_power_state', {
              owner: { kind: 'character', id: characterId }
            })
          ).resolves.toEqual({
            granted: [
              {
                owner: { kind: 'character', id: characterId },
                powerRef: { kind: 'spell', id: 'bless' },
                source: 'lookup'
              }
            ],
            prepared: []
          });

          await expect(
            helpers.registry.execute('prepare_power', {
              owner: { kind: 'character', id: characterId },
              powerRef: { kind: 'spell', id: 'bless' }
            })
          ).resolves.toEqual({
            owner: { kind: 'character', id: characterId },
            powerRef: { kind: 'spell', id: 'bless' },
            preparedAt: expect.any(String)
          });

          await expect(
            helpers.registry.execute('list_power_state', {
              owner: { kind: 'character', id: characterId }
            })
          ).resolves.toEqual({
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
          });

          return 'prepared';
        }
      }
    );

    await expect(session.handleInput('Prepare Bless.')).resolves.toEqual({
      output: 'prepared'
    });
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

    const campaigns = createCampaignRepository(db);
    const characters = createCharacterRepository(db);
    const derivedState = createCharacterDerivedStateRepository(db);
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

    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        campaignId,
        advancementDerivedStateLookup: createSpellGrantLookup('bless'),
        runNarration: async (_input, _context, helpers) => {
          const item = (await helpers.registry.execute('grant_owned_item', {
            owner: { kind: 'character', id: characterId },
            itemRef: { kind: 'item', id: 'chain_mail' },
            quantity: 1
          })) as { id: string };

          await helpers.registry.execute('set_owned_item_location', {
            itemInstanceId: item.id,
            location: 'equipped',
            assignmentKey: 'armor'
          });

          return 'equipped';
        }
      }
    );

    await expect(session.handleInput('Equip the chain mail.')).resolves.toEqual({
      output: 'equipped'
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

    const campaigns = createCampaignRepository(db);
    const cadenceState = createCadenceStateRepository(db);
    const characters = createCharacterRepository(db);
    const derivedState = createCharacterDerivedStateRepository(db);
    const entities = createEncounterEntityRepository(db);
    const resources = createRuntimeSubjectResourceRepository(db);
    const effects = createRuntimeSubjectEffectRepository(db);
    const campaignId = 'campaign-derived-state';
    const { systemId, systemVersion } = await createCapabilityEnabledRepoSystem();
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

    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        campaignId,
        advancementDerivedStateLookup: createSpellGrantLookup('bless'),
        runNarration: async (_input, _context, helpers) => {
          const item = (await helpers.registry.execute('grant_owned_item', {
            owner: { kind: 'character', id: characterId },
            itemRef: { kind: 'item', id: 'mace' },
            quantity: 1
          })) as { id: string };

          await helpers.registry.execute('set_owned_item_location', {
            itemInstanceId: item.id,
            location: 'assigned',
            assignmentKey: 'main_hand'
          });
          await helpers.registry.execute('prepare_power', {
            owner: { kind: 'character', id: characterId },
            powerRef: { kind: 'spell', id: 'bless' }
          });
          await helpers.registry.execute('start_combat', {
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

          const entity = (await helpers.registry.execute('instantiate_encounter_entity', {
            encounterId: 'enc_1',
            blueprintRef: { kind: 'creature', id: 'wolf' },
            displayNameOverride: 'Hungry Wolf',
            sideKey: 'foes'
          })) as { id: string; displayName: string };
          entityId = entity.id;

          await helpers.registry.execute('add_combatant', {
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

          await helpers.registry.execute('remove_encounter_entity', {
            entityId: entity.id,
            reasonCode: 'fled'
          });

          return 'runtime ok';
        }
      }
    );

    await expect(session.handleInput('Run runtime proof.')).resolves.toEqual({
      output: 'runtime ok'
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
