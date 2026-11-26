import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import YAML from 'yaml';
import { afterEach, describe, it } from 'vitest';
import { expect } from '../support/expect.js';
import { createLiveSession } from '../../src/app/bootstrap.js';
import { createDatabase, runMigrations } from '../../src/db/database.js';
import { createCampaignRepository } from '../../src/db/repositories/campaign-repository.js';
import { createCadenceStateRepository } from '../../src/db/repositories/cadence-state-repository.js';
import { createCharacterRepository } from '../../src/db/repositories/character-repository.js';
import { createCharacterDerivedStateRepository } from '../../src/db/repositories/character-derived-state-repository.js';
import { createEncounterEntityRepository } from '../../src/db/repositories/encounter-entity-repository.js';
import { createRuntimeSubjectEffectRepository } from '../../src/db/repositories/runtime-subject-effect-repository.js';
import { createRuntimeSubjectResourceRepository } from '../../src/db/repositories/runtime-subject-resource-repository.js';
import { createEventLog } from '../../src/memory/event-log.js';
import { createExplanationRepository } from '../../src/db/repositories/explanation-repository.js';
import { createPolicyVersionRepository } from '../../src/db/repositories/policy-version-repository.js';
import { createSessionRepository } from '../../src/db/repositories/session-repository.js';
import { createTurnRepository } from '../../src/db/repositories/turn-repository.js';
import { createPersistentToolRegistry } from '../../src/engine/persistent-tool-registry.js';

const tempDirs: string[] = [];

async function createTempDir() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'codex-dm-persistent-tools-'));
  tempDirs.push(dir);
  return dir;
}

async function createCapabilityEnabledSystem(systemsRoot: string) {
  const systemId = `advancement-derived-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const systemVersion = '0.0.1';
  const sourceRoot = path.join(process.cwd(), 'systems', 'example-fantasy', '0.2.0');
  const targetRoot = path.join(systemsRoot, systemId, systemVersion);
  const modulePath = path.join(targetRoot, 'module.yaml');

  await fs.cp(sourceRoot, targetRoot, { recursive: true });

  const moduleDocument = YAML.parse(await fs.readFile(modulePath, 'utf8')) as Record<
    string,
    unknown
  >;
  moduleDocument.id = systemId;
  moduleDocument.version = systemVersion;
  moduleDocument.capabilities = {
    families: ['rules_compendium_access', 'advancement_derived_actor_state'],
    advancementDerivedActorState: {
      provider: 'dnd5e_srd_v1',
      config: 'capabilities/advancement-derived-state.yaml'
    }
  };

  await fs.mkdir(path.join(targetRoot, 'capabilities'), { recursive: true });
  await fs.writeFile(modulePath, YAML.stringify(moduleDocument), 'utf8');
  await fs.writeFile(
    path.join(targetRoot, 'capabilities', 'advancement-derived-state.yaml'),
    [
      'canonicalAdvancementPath: /mechanics/advancement',
      'lookupRoles: {}',
      'compatibility:',
      '  derivedCacheLayout: dnd5e_srd_v1'
    ].join('\n'),
    'utf8'
  );

  const definitionsPath = path.join(targetRoot, 'compendium', 'definitions.yaml');
  const definitions = YAML.parse(await fs.readFile(definitionsPath, 'utf8')) as {
    kinds: Array<Record<string, unknown>>;
  };
  definitions.kinds.push({
    id: 'creature',
    dataSchema: 'schema/creature.schema.yaml',
    filterableFacetKeys: ['role']
  });
  await fs.writeFile(definitionsPath, YAML.stringify(definitions), 'utf8');
  await fs.writeFile(
    path.join(targetRoot, 'compendium', 'schema', 'creature.schema.yaml'),
    ['type: object', 'additionalProperties: true'].join('\n'),
    'utf8'
  );

  const recordsPath = path.join(targetRoot, 'compendium', 'records.yaml');
  const recordsDocument = YAML.parse(await fs.readFile(recordsPath, 'utf8')) as {
    records: Array<Record<string, unknown>>;
  };
  recordsDocument.records.push({
    kind: 'creature',
    id: 'wolf',
    name: 'Wolf',
    aliases: [],
    summary: 'A lean hunting wolf.',
    text: 'A fast predator that fights with tooth and momentum.',
    tags: ['beast'],
    facets: [
      {
        key: 'role',
        type: 'string',
        value: 'skirmisher'
      }
    ],
    linkedRules: [{ kind: 'rules_section', id: 'initiative' }],
    relationships: [],
    source: [{ sourceId: 'core_rules', citation: 'Core Rules', locator: 'Wolf' }],
    data: {
      defense: {
        armor_class: 13
      }
    }
  });
  await fs.writeFile(recordsPath, YAML.stringify(recordsDocument), 'utf8');

  const profilesPath = path.join(targetRoot, 'resolution', 'profiles.yaml');
  const profilesDocument = YAML.parse(await fs.readFile(profilesPath, 'utf8')) as {
    profiles: Array<Record<string, unknown>>;
  };
  const longswordAttack = profilesDocument.profiles.find(
    (profile) => profile.id === 'longsword_attack'
  );

  if (longswordAttack && typeof longswordAttack.target === 'object' && longswordAttack.target) {
    (longswordAttack.target as Record<string, unknown>).source = 'module_sheet';
  }

  await fs.writeFile(profilesPath, YAML.stringify(profilesDocument), 'utf8');

  return {
    systemId,
    systemVersion
  };
}

function createSpellGrantLookup(powerId: string) {
  return {
    resolveTrackRef: () => ({ kind: 'class' as const, id: 'cleric' }),
    resolveNumericScale: () => 2,
    resolveGrantedAccess: () => [{ kind: 'spell' as const, id: powerId }]
  };
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('createPersistentToolRegistry', () => {
  it('reconciles existing campaign characters into runtime state on registry startup without repeating unchanged events', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: () => Promise.resolve('unused')
      }
    );

    const importResult = await session.handleInput('/character import apprentice-scout');
    const characterId = importResult.output.split(': ').at(-1);

    if (!characterId) {
      throw new Error('Expected import output to include a character id');
    }

    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    db.prepare(
      `DELETE FROM runtime_subject_resource_states
       WHERE subject_kind = 'character' AND subject_id = ?`
    ).run(characterId);

    const registry = createPersistentToolRegistry({
      campaignId: 'default-campaign',
      dataFile: path.join(dataDir, 'codex-dm.sqlite'),
      systemsRoot: path.join(process.cwd(), 'systems'),
      systemId: 'example-fantasy',
      systemVersion: '0.2.0',
      sessionId: session.sessionId
    });

    await expect(
      registry.execute('get_character_runtime_state', {
        characterId
      })
    ).resolves.toMatchObject({
      characterId,
      resources: [
        {
          resourceId: 'stamina',
          currentValue: 6,
          maxValue: 6
        }
      ]
    });

    expect(
      db
        .prepare(
          `SELECT COUNT(*) AS count
         FROM event_log
         WHERE session_id = ?
           AND kind = 'character_state_reconciled'
           AND payload_json LIKE '%"trigger":"startup"%'`
        )
        .get(session.sessionId)
    ).toEqual({
      count: 1
    });

    createPersistentToolRegistry({
      campaignId: 'default-campaign',
      dataFile: path.join(dataDir, 'codex-dm.sqlite'),
      systemsRoot: path.join(process.cwd(), 'systems'),
      systemId: 'example-fantasy',
      systemVersion: '0.2.0',
      sessionId: session.sessionId
    });

    expect(
      db
        .prepare(
          `SELECT COUNT(*) AS count
         FROM event_log
         WHERE session_id = ?
           AND kind = 'character_state_reconciled'
           AND payload_json LIKE '%"trigger":"startup"%'`
        )
        .get(session.sessionId)
    ).toEqual({
      count: 1
    });
  });

  it('emits startup reconciliation when only resource visibility changed', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: () => Promise.resolve('unused')
      }
    );

    const importResult = await session.handleInput('/character import apprentice-scout');
    const characterId = importResult.output.split(': ').at(-1);

    if (!characterId) {
      throw new Error('Expected import output to include a character id');
    }

    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    db.prepare(
      `UPDATE runtime_subject_resource_states
       SET visibility = 'gm_hidden'
       WHERE subject_kind = 'character' AND subject_id = ? AND resource_id = 'stamina'`
    ).run(characterId);

    createPersistentToolRegistry({
      campaignId: 'default-campaign',
      dataFile: path.join(dataDir, 'codex-dm.sqlite'),
      systemsRoot: path.join(process.cwd(), 'systems'),
      systemId: 'example-fantasy',
      systemVersion: '0.2.0',
      sessionId: session.sessionId
    });

    const startupEvents = db
      .prepare(
        `SELECT payload_json AS payloadJson
         FROM event_log
         WHERE session_id = ?
           AND kind = 'character_state_reconciled'
           AND payload_json LIKE '%"trigger":"startup"%'
         ORDER BY id ASC`
      )
      .all(session.sessionId) as Array<{ payloadJson: string }>;

    expect(startupEvents).toHaveLength(1);
    expect(JSON.parse(startupEvents[0].payloadJson)).toMatchObject({
      characterId,
      trigger: 'startup',
      initializedResources: [],
      clampedResources: [],
      maxValueChangedResources: [],
      visibilityChangedResources: [
        {
          resourceId: 'stamina',
          fromVisibility: 'gm_hidden',
          toVisibility: 'public'
        }
      ]
    });
  });

  it('attributes runtime mutations using the session turn-context file', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: () => Promise.resolve('unused')
      }
    );

    const importResult = await session.handleInput('/character import apprentice-scout');
    const characterId = importResult.output.split(': ').at(-1);

    if (!characterId) {
      throw new Error('Expected import output to include a character id');
    }

    const turnContextFile = path.join(dataDir, 'turn-context.json');
    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    const turns = createTurnRepository(db);
    const turn = turns.start({
      sessionId: session.sessionId,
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

    const registry = createPersistentToolRegistry({
      campaignId: 'default-campaign',
      dataFile: path.join(dataDir, 'codex-dm.sqlite'),
      systemsRoot: path.join(process.cwd(), 'systems'),
      systemId: 'example-fantasy',
      systemVersion: '0.2.0',
      sessionId: session.sessionId,
      turnContextFile
    });

    await registry.execute('spend_resource', {
      characterId,
      resourceId: 'stamina',
      amount: 1,
      reasonCode: 'ability_used'
    });

    const runtimeEvent = db
      .prepare(
        `SELECT turn_id AS turnId, policy_version_id AS policyVersionId
         FROM event_log
         WHERE session_id = ?
           AND kind = 'resource_state_changed'
         ORDER BY id DESC
         LIMIT 1`
      )
      .get(session.sessionId);

    expect(runtimeEvent).toEqual({
      turnId: turn.id,
      policyVersionId: 1
    });
  });

  it('allows deterministic tool use with an empty turn-context file', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: () => Promise.resolve('unused')
      }
    );

    const importResult = await session.handleInput('/character import apprentice-scout');
    const characterId = importResult.output.split(': ').at(-1);

    if (!characterId) {
      throw new Error('Expected import output to include a character id');
    }

    const turnContextFile = path.join(dataDir, 'turn-context.json');
    await fs.writeFile(turnContextFile, JSON.stringify({}), 'utf8');

    const registry = createPersistentToolRegistry({
      campaignId: 'default-campaign',
      dataFile: path.join(dataDir, 'codex-dm.sqlite'),
      systemsRoot: path.join(process.cwd(), 'systems'),
      systemId: 'example-fantasy',
      systemVersion: '0.2.0',
      sessionId: session.sessionId,
      turnContextFile
    });

    await expect(
      registry.execute('spend_resource', {
        characterId,
        resourceId: 'stamina',
        amount: 1,
        reasonCode: 'ability_used'
      })
    ).resolves.toMatchObject({
      characterId,
      resourceId: 'stamina',
      after: {
        currentValue: 5,
        maxValue: 6
      },
      visibility: 'public'
    });

    const runtimeEvent = createDatabase(path.join(dataDir, 'codex-dm.sqlite'))
      .prepare(
        `SELECT turn_id AS turnId, policy_version_id AS policyVersionId
         FROM event_log
         WHERE session_id = ?
           AND kind = 'resource_state_changed'
         ORDER BY id DESC
         LIMIT 1`
      )
      .get(session.sessionId);

    expect(runtimeEvent).toEqual({
      turnId: null,
      policyVersionId: null
    });
  });

  it('skips startup backfill for campaign characters outside the pinned module coordinates', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: () => Promise.resolve('unused')
      }
    );

    const importResult = await session.handleInput('/character import apprentice-scout');
    const characterId = importResult.output.split(': ').at(-1);

    if (!characterId) {
      throw new Error('Expected import output to include a character id');
    }

    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    db.prepare(
      `UPDATE runtime_characters
       SET system_module_version = '9.9.9'
       WHERE id = ?`
    ).run(characterId);
    db.prepare(
      `DELETE FROM runtime_subject_resource_states
       WHERE subject_kind = 'character' AND subject_id = ?`
    ).run(characterId);
    db.prepare('DELETE FROM event_log').run();

    createPersistentToolRegistry({
      campaignId: 'default-campaign',
      dataFile: path.join(dataDir, 'codex-dm.sqlite'),
      systemsRoot: path.join(process.cwd(), 'systems'),
      systemId: 'example-fantasy',
      systemVersion: '0.2.0',
      sessionId: session.sessionId
    });

    expect(
      db
        .prepare(
          `SELECT COUNT(*) AS count
         FROM runtime_subject_resource_states
         WHERE subject_kind = 'character' AND subject_id = ?`
        )
        .get(characterId)
    ).toEqual({ count: 0 });
    expect(
      db
        .prepare(
          `SELECT COUNT(*) AS count
         FROM event_log
         WHERE session_id = ?
           AND kind = 'character_state_reconciled'`
        )
        .get(session.sessionId)
    ).toEqual({ count: 0 });
  });

  it('scopes registry character surfaces to the pinned module coordinates', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: () => Promise.resolve('unused')
      }
    );

    const firstImport = await session.handleInput('/character import apprentice-scout');
    const mismatchedCharacterId = firstImport.output.split(': ').at(-1);

    if (!mismatchedCharacterId) {
      throw new Error('Expected first import output to include a character id');
    }

    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    db.prepare(
      `UPDATE runtime_characters
       SET system_module_version = '9.9.9'
       WHERE id = ?`
    ).run(mismatchedCharacterId);

    const secondImport = await session.handleInput('/character import apprentice-scout');
    const matchingCharacterId = secondImport.output.split(': ').at(-1);

    if (!matchingCharacterId) {
      throw new Error('Expected second import output to include a character id');
    }

    const registry = createPersistentToolRegistry({
      campaignId: 'default-campaign',
      dataFile: path.join(dataDir, 'codex-dm.sqlite'),
      systemsRoot: path.join(process.cwd(), 'systems'),
      systemId: 'example-fantasy',
      systemVersion: '0.2.0',
      sessionId: session.sessionId
    });

    await expect(registry.execute('list_characters', {})).resolves.toEqual({
      characters: [
        expect.objectContaining({
          id: matchingCharacterId,
          displayName: 'Tamsin Vale'
        })
      ]
    });

    await expect(
      registry.execute('export_character_yaml', {
        characterId: mismatchedCharacterId
      })
    ).rejects.toThrow(/Character not found/);
    await expect(
      registry.execute('reload_character_yaml', {
        characterId: mismatchedCharacterId
      })
    ).rejects.toThrow(/Character not found/);

    const checkpointResult = (await registry.execute('save_checkpoint', {
      label: 'registry-scoped'
    })) as { checkpointId: string };
    const checkpoint = db
      .prepare(
        `SELECT snapshot_json AS snapshotJson
         FROM checkpoints
         WHERE id = ?`
      )
      .get(checkpointResult.checkpointId) as { snapshotJson: string };

    expect(JSON.parse(checkpoint.snapshotJson)).toMatchObject({
      party: [
        {
          id: matchingCharacterId,
          displayName: 'Tamsin Vale'
        }
      ]
    });
  });

  it('rolls back reload reconciliation writes when reconciliation audit append fails', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: () => Promise.resolve('unused')
      }
    );

    const importResult = await session.handleInput('/character import apprentice-scout');
    const characterId = importResult.output.split(': ').at(-1);

    if (!characterId) {
      throw new Error('Expected import output to include a character id');
    }

    const exportResult = await session.handleInput('/character export');
    const exportPath = exportResult.output.split(': ').at(-1);

    if (!exportPath) {
      throw new Error('Expected export output to include a file path');
    }

    await fs.writeFile(
      exportPath,
      `identity:
  name: Tamsin Vale
  archetype: Scout
narrative:
  origin: River watch
mechanics:
  core:
    focus: endurance
resources:
  stamina:
    current: 4
    max: 6
`,
      'utf8'
    );

    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);

    const beforeCharacter = db
      .prepare(
        `SELECT
           sheet_version AS sheetVersion,
           module_sheet_json AS moduleSheetJson
         FROM runtime_characters
         WHERE id = ?`
      )
      .get(characterId) as { sheetVersion: number; moduleSheetJson: string };
    const beforeResource = db
      .prepare(
        `SELECT
           current_value AS currentValue,
           max_value AS maxValue
         FROM runtime_subject_resource_states
         WHERE subject_kind = 'character' AND subject_id = ? AND resource_id = 'stamina'`
      )
      .get(characterId) as { currentValue: number; maxValue: number };
    const beforeReconciledEventCount = db
      .prepare(
        `SELECT COUNT(*) AS count
         FROM event_log
         WHERE session_id = ?
           AND kind = 'character_state_reconciled'`
      )
      .get(session.sessionId) as { count: number };

    db.exec(`
      CREATE TRIGGER abort_character_reconciled_event
      BEFORE INSERT ON event_log
      WHEN NEW.kind = 'character_state_reconciled'
      BEGIN
        SELECT RAISE(FAIL, 'event log unavailable');
      END;
    `);

    const registry = createPersistentToolRegistry({
      campaignId: 'default-campaign',
      dataFile: path.join(dataDir, 'codex-dm.sqlite'),
      systemsRoot: path.join(process.cwd(), 'systems'),
      systemId: 'example-fantasy',
      systemVersion: '0.2.0',
      sessionId: session.sessionId
    });

    await expect(
      registry.execute('reload_character_yaml', {
        characterId
      })
    ).rejects.toThrow(/event log unavailable/);

    expect(
      db
        .prepare(
          `SELECT
           sheet_version AS sheetVersion,
           module_sheet_json AS moduleSheetJson
         FROM runtime_characters
         WHERE id = ?`
        )
        .get(characterId)
    ).toEqual(beforeCharacter);
    expect(
      db
        .prepare(
          `SELECT
           current_value AS currentValue,
           max_value AS maxValue
         FROM runtime_subject_resource_states
         WHERE subject_kind = 'character' AND subject_id = ? AND resource_id = 'stamina'`
        )
        .get(characterId)
    ).toEqual(beforeResource);
    expect(
      db
        .prepare(
          `SELECT COUNT(*) AS count
         FROM event_log
         WHERE session_id = ?
           AND kind = 'character_state_reconciled'`
        )
        .get(session.sessionId)
    ).toEqual(beforeReconciledEventCount);
  });

  it('fails fast when requested module coordinates do not match the campaign pin even if the requested module is missing', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: () => Promise.resolve('unused')
      }
    );

    const dataFile = path.join(dataDir, 'codex-dm.sqlite');

    expect(() =>
      createPersistentToolRegistry({
        campaignId: 'default-campaign',
        dataFile,
        systemsRoot: path.join(process.cwd(), 'systems'),
        systemId: 'example-fantasy',
        systemVersion: '9.9.9',
        sessionId: session.sessionId
      })
    ).toThrow(
      /Campaign default-campaign is pinned to example-fantasy@0\.2\.0, but registry requested example-fantasy@9\.9\.9/
    );
  });

  it('fails fast when the requested campaign does not exist', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: () => Promise.resolve('unused')
      }
    );

    const dataFile = path.join(dataDir, 'codex-dm.sqlite');

    expect(() =>
      createPersistentToolRegistry({
        campaignId: 'missing-campaign',
        dataFile,
        systemsRoot: path.join(process.cwd(), 'systems'),
        systemId: 'example-fantasy',
        systemVersion: '0.2.0',
        sessionId: session.sessionId
      })
    ).toThrow(/Missing campaign: missing-campaign/);
  });

  it('fails fast when the requested session belongs to a different campaign', async () => {
    const dataDir = await createTempDir();
    createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: () => Promise.resolve('unused')
      }
    );

    const dataFile = path.join(dataDir, 'codex-dm.sqlite');
    const db = createDatabase(dataFile);
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const sessions = createSessionRepository(db);
    const otherCampaignId = campaigns.create({
      name: 'Other Campaign',
      playMode: 'solo'
    });
    const otherSessionId = sessions.create({
      campaignId: otherCampaignId,
      title: 'Other Session'
    });

    expect(() =>
      createPersistentToolRegistry({
        campaignId: 'default-campaign',
        dataFile,
        systemsRoot: path.join(process.cwd(), 'systems'),
        systemId: 'example-fantasy',
        systemVersion: '0.2.0',
        sessionId: otherSessionId
      })
    ).toThrow(
      new RegExp(
        `Session ${otherSessionId} belongs to campaign ${otherCampaignId}, but registry requested campaign default-campaign`
      )
    );
  });

  it('fails fast when the requested session does not exist', async () => {
    const dataDir = await createTempDir();
    createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: () => Promise.resolve('unused')
      }
    );

    const dataFile = path.join(dataDir, 'codex-dm.sqlite');

    expect(() =>
      createPersistentToolRegistry({
        campaignId: 'default-campaign',
        dataFile,
        systemsRoot: path.join(process.cwd(), 'systems'),
        systemId: 'example-fantasy',
        systemVersion: '0.2.0',
        sessionId: 'missing-session'
      })
    ).toThrow(/Missing session: missing-session/);
  });

  it('fails fast when an enabled advancement-derived-state system has no lookup wiring', async () => {
    const dataDir = await createTempDir();
    const dataFile = path.join(dataDir, 'codex-dm.sqlite');
    const db = createDatabase(dataFile);
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const sessions = createSessionRepository(db);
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

    expect(() =>
      createPersistentToolRegistry({
        campaignId,
        dataFile,
        systemsRoot,
        systemId,
        systemVersion,
        sessionId
      })
    ).toThrow(/advancementDerivedStateLookup is required/);
  });

  it('derives granted power access for collection tools from advancement outputs at registry startup', async () => {
    const dataDir = await createTempDir();
    const dataFile = path.join(dataDir, 'codex-dm.sqlite');
    const db = createDatabase(dataFile);
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const characters = createCharacterRepository(db);
    const sessions = createSessionRepository(db);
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

    const registry = createPersistentToolRegistry({
      campaignId,
      dataFile,
      systemsRoot,
      systemId,
      systemVersion,
      sessionId,
      advancementDerivedStateLookup: createSpellGrantLookup('bless')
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

    const campaigns = createCampaignRepository(db);
    const cadenceState = createCadenceStateRepository(db);
    const characters = createCharacterRepository(db);
    const derivedState = createCharacterDerivedStateRepository(db);
    const entities = createEncounterEntityRepository(db);
    const resources = createRuntimeSubjectResourceRepository(db);
    const effects = createRuntimeSubjectEffectRepository(db);
    const policyVersions = createPolicyVersionRepository(db);
    const sessions = createSessionRepository(db);
    const turns = createTurnRepository(db);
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

    const registry = createPersistentToolRegistry({
      campaignId,
      dataFile,
      systemsRoot,
      systemId,
      systemVersion,
      sessionId,
      turnContextFile,
      advancementDerivedStateLookup: createSpellGrantLookup('bless')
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
    expect(cadenceState.listEncounterCombatants('enc_1')).toEqual([
      expect.objectContaining({
        combatantId: characterId,
        subject: { kind: 'character', id: characterId }
      })
    ]);
  });

  it('routes narrative tools through the persistent registry and records influence explanations', async () => {
    const dataDir = await createTempDir();
    const dataFile = path.join(dataDir, 'codex-dm.sqlite');
    const db = createDatabase(dataFile);
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const sessions = createSessionRepository(db);
    const turns = createTurnRepository(db);
    const policyVersions = createPolicyVersionRepository(db);
    const explanations = createExplanationRepository(db);
    const eventLog = createEventLog(db);

    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo',
      activePolicyVersion: 1
    });
    const sessionId = sessions.create({
      campaignId,
      title: 'Session 1'
    });

    policyVersions.upsert({
      campaignId,
      version: 1,
      status: 'active',
      activatedAt: '2026-04-19T10:00:00.000Z'
    });

    const turn = turns.start({
      sessionId,
      policyVersionId: 1
    });

    const turnContextFile = path.join(dataDir, 'turn-context.json');
    await fs.writeFile(
      turnContextFile,
      JSON.stringify({
        turnId: turn.id,
        policyVersionId: turn.policyVersionId
      }),
      'utf8'
    );

    const registry = createPersistentToolRegistry({
      campaignId,
      dataFile,
      systemsRoot: path.join(process.cwd(), 'systems'),
      systemId: 'example-fantasy',
      systemVersion: '0.2.0',
      sessionId,
      turnContextFile
    });

    await registry.execute('register_narrative_ref', {
      refKind: 'npc',
      refId: 'seer',
      displayName: 'The Seer'
    });
    await registry.execute('register_narrative_ref', {
      refKind: 'npc',
      refId: 'oracle',
      displayName: 'The Oracle'
    });

    const relationship = (await registry.execute('upsert_relationship_state', {
      kind: 'trust',
      source: {
        kind: 'npc',
        id: 'seer'
      },
      target: {
        kind: 'npc',
        id: 'oracle'
      },
      summary: 'The seer trusts the oracle.'
    })) as { id: string };

    const outcomeEventId = eventLog.append(
      sessionId,
      'gm_response',
      { text: 'The omen changes the party route.' },
      'public',
      {
        turnId: turn.id,
        policyVersionId: turn.policyVersionId
      }
    );

    const influence = await registry.execute('record_narrative_influence', {
      stateIds: [relationship.id],
      outcomeEventId,
      summary: 'The omen redirects the party toward the sanctum.'
    });

    expect(influence).toMatchObject({
      decisionKind: 'narrative_influence',
      outcomeEventId,
      stateIds: [relationship.id]
    });

    expect(explanations.listByTurn(turn.id)).toEqual([
      expect.objectContaining({
        decisionKind: 'narrative_influence',
        outcomeEventId,
        stateIds: [relationship.id],
        visibility: 'owner_audit'
      })
    ]);

    expect(
      db
        .prepare(
          `SELECT kind, visibility, payload_json AS payloadJson
           FROM event_log
           WHERE session_id = ?
             AND kind IN ('narrative_ref_registered', 'relationship_state_changed', 'narrative_influence_recorded')
           ORDER BY id ASC`
        )
        .all(sessionId)
    ).toEqual([
      expect.objectContaining({
        kind: 'narrative_ref_registered',
        visibility: 'owner_audit'
      }),
      expect.objectContaining({
        kind: 'narrative_ref_registered',
        visibility: 'owner_audit'
      }),
      expect.objectContaining({
        kind: 'relationship_state_changed',
        visibility: 'public'
      }),
      expect.objectContaining({
        kind: 'narrative_influence_recorded',
        visibility: 'public'
      })
    ]);
  });

  it('scopes compendium tools to the campaign pinned module pack', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: () => Promise.resolve('unused')
      }
    );

    const registry = createPersistentToolRegistry({
      campaignId: 'default-campaign',
      dataFile: path.join(dataDir, 'codex-dm.sqlite'),
      systemsRoot: path.join(process.cwd(), 'systems'),
      systemId: 'example-fantasy',
      systemVersion: '0.2.0',
      sessionId: session.sessionId
    });

    await expect(
      registry.execute('get_compendium_entry', {
        kind: 'spell',
        idOrName: 'Ember Dart'
      })
    ).resolves.toEqual({
      entry: expect.objectContaining({
        kind: 'spell',
        id: 'ember_dart'
      })
    });

    await expect(
      registry.execute('build_play_rules_bundle', {
        recipeId: 'starter_class_reference',
        focusRefs: [{ kind: 'class', id: 'fighter' }]
      })
    ).resolves.toEqual({
      bundle: expect.objectContaining({
        recipeId: 'starter_class_reference',
        focusRefs: [{ kind: 'class', id: 'fighter' }]
      })
    });
  }, 10000);

  it('omits record_narrative_influence without a turn-context file', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: () => Promise.resolve('unused')
      }
    );

    const registry = createPersistentToolRegistry({
      campaignId: 'default-campaign',
      dataFile: path.join(dataDir, 'codex-dm.sqlite'),
      systemsRoot: path.join(process.cwd(), 'systems'),
      systemId: 'example-fantasy',
      systemVersion: '0.2.0',
      sessionId: session.sessionId
    });

    expect(registry.tools.map((tool) => tool.name)).not.toContain('record_narrative_influence');
    await expect(
      registry.execute('record_narrative_influence', {
        stateIds: ['rel-1'],
        summary: 'The omen redirects the party.'
      })
    ).rejects.toThrow('Unknown tool: record_narrative_influence');
  }, 10000);
});
