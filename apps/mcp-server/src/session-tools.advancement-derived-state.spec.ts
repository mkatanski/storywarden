import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import {
  DrizzleCampaignRepository,
  DrizzlePolicyVersionRepository,
  DrizzleSessionRepository
} from '@storywarden/campaigns/testing';
import { DrizzleCombatStateRepository } from '@storywarden/combat/testing';
import {
  SqliteCharacterRepository,
  SqliteCharacterDerivedStateRepository,
  SqliteEncounterEntityRepository,
  SqliteRuntimeSubjectEffectRepository,
  SqliteRuntimeSubjectResourceRepository
} from '@storywarden/characters/testing';
import { DrizzleTurnRepository } from '@storywarden/audit/testing';
import { StaticCharacterRulesLookups } from '@storywarden/characters/testing';
import {
  createCapabilityEnabledSystem,
  createSpellGrantRulesLookups
} from '@storywarden/play/testing';
import { cleanupTempDirs, createTempDir } from './testing/session-fixture';
import { closeToolRegistries, openToolRegistry } from './testing/tool-registries';
import { gameDatabaseOn, drizzleDatabaseOn } from '@storywarden/core/testing';

afterEach(closeToolRegistries);
afterEach(cleanupTempDirs);

describe('SessionTools', () => {
  it('fails fast when the rules lookups serve no lookup for an enabled advancement-derived-state system', async () => {
    const dataDir = await createTempDir();
    const dataFile = path.join(dataDir, 'codex-dm.sqlite');
    const db = createDatabase(dataFile);
    runMigrations(db);
    const drizzle = drizzleDatabaseOn(db);

    const campaigns = new DrizzleCampaignRepository(drizzle);
    const sessions = new DrizzleSessionRepository(drizzle);
    const systemsRoot = path.join(dataDir, 'systems');
    const { systemId, systemVersion } = await createCapabilityEnabledSystem(systemsRoot);
    const campaignId = campaigns.create({
      name: 'Derived State Campaign',
      playMode: 'solo',
      systemModuleId: systemId,
      systemModuleVersion: systemVersion,
      locale: 'en',
      activePolicyVersion: 1
    });
    const sessionId = sessions.create({
      campaignId,
      title: 'Current Session'
    });

    await expect(
      openToolRegistry({
        campaignId,
        dataFile,
        systemsRoot,
        systemId,
        systemVersion,
        sessionId,
        characterRulesLookups: new StaticCharacterRulesLookups()
      })
    ).rejects.toThrow(/advancementDerivedStateLookup is required/);
  });

  it("serves the default lookup of the pinned module's provider, as the MCP server process does", async () => {
    const dataDir = await createTempDir();
    const dataFile = path.join(dataDir, 'codex-dm.sqlite');
    const db = createDatabase(dataFile);
    runMigrations(db);
    const drizzle = drizzleDatabaseOn(db);

    const campaigns = new DrizzleCampaignRepository(drizzle);
    const sessions = new DrizzleSessionRepository(drizzle);
    const systemsRoot = path.join(dataDir, 'systems');
    const { systemId, systemVersion } = await createCapabilityEnabledSystem(systemsRoot);
    const campaignId = campaigns.create({
      name: 'Derived State Campaign',
      playMode: 'solo',
      systemModuleId: systemId,
      systemModuleVersion: systemVersion,
      locale: 'en',
      activePolicyVersion: 1
    });
    const sessionId = sessions.create({ campaignId, title: 'Current Session' });
    const registry = await openToolRegistry({
      campaignId,
      dataFile,
      systemsRoot,
      systemId,
      systemVersion,
      sessionId
    });

    await expect(registry.execute('list_characters', {})).resolves.toEqual({ characters: [] });
    // The module comes from the systems root of the arguments, not the repository's.
    await expect(
      registry.execute('get_compendium_entry', { kind: 'creature', idOrName: 'Wolf' })
    ).resolves.toMatchObject({ entry: { kind: 'creature', id: 'wolf' } });
  });

  it('derives granted power access for collection tools from advancement outputs at registry startup', async () => {
    const dataDir = await createTempDir();
    const dataFile = path.join(dataDir, 'codex-dm.sqlite');
    const db = createDatabase(dataFile);
    runMigrations(db);
    const database = gameDatabaseOn(db);
    const drizzle = drizzleDatabaseOn(db);

    const campaigns = new DrizzleCampaignRepository(drizzle);
    const characters = new SqliteCharacterRepository(database);
    const sessions = new DrizzleSessionRepository(drizzle);
    const systemsRoot = path.join(dataDir, 'systems');
    const { systemId, systemVersion } = await createCapabilityEnabledSystem(systemsRoot);
    const campaignId = campaigns.create({
      name: 'Derived State Campaign',
      playMode: 'solo',
      systemModuleId: systemId,
      systemModuleVersion: systemVersion,
      locale: 'en',
      activePolicyVersion: 1
    });
    const sessionId = sessions.create({
      campaignId,
      title: 'Current Session'
    });
    const characterId = 'pc_cleric_1';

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

    const registry = await openToolRegistry({
      campaignId,
      dataFile,
      systemsRoot,
      systemId,
      systemVersion,
      sessionId,
      characterRulesLookups: createSpellGrantRulesLookups('bless')
    });

    await expect(
      registry.execute('list_power_state', {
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
      registry.execute('prepare_power', {
        owner: { kind: 'character', id: characterId },
        powerRef: { kind: 'spell', id: 'bless' }
      })
    ).resolves.toEqual({
      owner: { kind: 'character', id: characterId },
      powerRef: { kind: 'spell', id: 'bless' },
      preparedAt: expect.any(String)
    });

    await expect(
      registry.execute('list_power_state', {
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
  });

  it('prepares powers, instantiates encounter entities, and cleans them up in the live registry', async () => {
    const dataDir = await createTempDir();
    const dataFile = path.join(dataDir, 'codex-dm.sqlite');
    const db = createDatabase(dataFile);
    runMigrations(db);
    const database = gameDatabaseOn(db);
    const drizzle = drizzleDatabaseOn(db);

    const campaigns = new DrizzleCampaignRepository(drizzle);
    const combatState = new DrizzleCombatStateRepository(drizzle);
    const characters = new SqliteCharacterRepository(database);
    const derivedState = new SqliteCharacterDerivedStateRepository(database);
    const entities = new SqliteEncounterEntityRepository(database);
    const resources = new SqliteRuntimeSubjectResourceRepository(database);
    const effects = new SqliteRuntimeSubjectEffectRepository(database);
    const policyVersions = new DrizzlePolicyVersionRepository(drizzle);
    const sessions = new DrizzleSessionRepository(drizzle);
    const turns = new DrizzleTurnRepository(drizzle);
    const systemsRoot = path.join(dataDir, 'systems');
    const { systemId, systemVersion } = await createCapabilityEnabledSystem(systemsRoot);
    const campaignId = campaigns.create({
      name: 'Derived State Campaign',
      playMode: 'solo',
      systemModuleId: systemId,
      systemModuleVersion: systemVersion,
      locale: 'en',
      activePolicyVersion: 1
    });
    const sessionId = sessions.create({
      campaignId,
      title: 'Current Session'
    });
    const turnContextFile = path.join(dataDir, 'turn-context.json');
    const characterId = 'pc_cleric_1';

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
        summary: ['Cleric'],
        attacks: {
          longsword: {
            hit_bonus: 5
          }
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
    policyVersions.upsert({
      campaignId,
      version: 1,
      status: 'active',
      activatedAt: '2026-04-22T12:00:00.000Z'
    });
    const turn = turns.start({
      sessionId,
      policyVersionId: 1
    });
    await fs.writeFile(
      turnContextFile,
      JSON.stringify({
        turnId: turn.id,
        policyVersionId: 1
      }),
      'utf8'
    );

    const registry = await openToolRegistry({
      campaignId,
      dataFile,
      systemsRoot,
      systemId,
      systemVersion,
      sessionId,
      turnContextFile,
      characterRulesLookups: createSpellGrantRulesLookups('bless')
    });

    await registry.execute('start_combat', {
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

    await expect(
      registry.execute('prepare_power', {
        owner: { kind: 'character', id: characterId },
        powerRef: { kind: 'spell', id: 'bless' }
      })
    ).resolves.toMatchObject({
      owner: { kind: 'character', id: characterId },
      powerRef: { kind: 'spell', id: 'bless' }
    });

    const entity = (await registry.execute('instantiate_encounter_entity', {
      encounterId: 'enc_1',
      blueprintRef: { kind: 'creature', id: 'wolf' },
      displayNameOverride: 'Hungry Wolf',
      sideKey: 'foes'
    })) as {
      id: string;
      displayName: string;
      moduleState: Record<string, unknown>;
    };

    await registry.execute('add_combatant', {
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

    await expect(
      registry.execute('resolve_attack', {
        profileId: 'longsword_attack',
        actorSubject: { kind: 'character', id: characterId },
        opponentSubject: { kind: 'encounter_entity', id: entity.id },
        actor: {
          source: 'auto',
          reasonCode: 'automatic_hit'
        }
      })
    ).resolves.toMatchObject({
      kind: 'attack',
      actorSubject: { kind: 'character', id: characterId },
      opponentSubject: { kind: 'encounter_entity', id: entity.id },
      target: {
        kind: 'armor_class',
        value: 13
      }
    });

    await expect(
      registry.execute('remove_encounter_entity', {
        entityId: entity.id,
        reasonCode: 'fled'
      })
    ).resolves.toEqual({
      entityId: entity.id,
      removedCombatantIds: [entity.id]
    });

    expect(entities.get(entity.id)).toMatchObject({
      id: entity.id,
      status: 'removed'
    });
    expect(resources.listBySubject({ kind: 'encounter_entity', id: entity.id })).toEqual([]);
    expect(effects.listActiveBySubject({ kind: 'encounter_entity', id: entity.id })).toEqual([]);
    expect(combatState.listEncounterCombatants('enc_1')).toEqual([
      expect.objectContaining({
        combatantId: characterId,
        subject: { kind: 'character', id: characterId }
      })
    ]);
  });
});
