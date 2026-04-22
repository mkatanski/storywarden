import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import YAML from 'yaml';
import { afterEach, describe, expect, it } from 'vitest';
import { createLiveSession } from '../../src/app/bootstrap.js';
import { createDatabase, runMigrations } from '../../src/db/database.js';
import { createCampaignRepository } from '../../src/db/repositories/campaign-repository.js';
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

  return {
    systemId,
    systemVersion
  };
}

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))
  );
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
        runNarration: async () => 'unused'
      }
    );

    const importResult = await session.handleInput('/character import apprentice-scout');
    const characterId = importResult.output.split(': ').at(-1);

    if (!characterId) {
      throw new Error('Expected import output to include a character id');
    }

    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    db.prepare('DELETE FROM character_resource_states WHERE character_id = ?').run(characterId);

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
      db.prepare(
        `SELECT COUNT(*) AS count
         FROM event_log
         WHERE session_id = ?
           AND kind = 'character_state_reconciled'
           AND payload_json LIKE '%"trigger":"startup"%'`
      ).get(session.sessionId)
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
      db.prepare(
        `SELECT COUNT(*) AS count
         FROM event_log
         WHERE session_id = ?
           AND kind = 'character_state_reconciled'
           AND payload_json LIKE '%"trigger":"startup"%'`
      ).get(session.sessionId)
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
        runNarration: async () => 'unused'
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
      `UPDATE character_resource_states
       SET visibility = 'gm_hidden'
       WHERE character_id = ? AND resource_id = 'stamina'`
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
    expect(JSON.parse(startupEvents[0]!.payloadJson)).toMatchObject({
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
        runNarration: async () => 'unused'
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
        runNarration: async () => 'unused'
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
        runNarration: async () => 'unused'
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
    db.prepare('DELETE FROM character_resource_states WHERE character_id = ?').run(characterId);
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
      db.prepare(
        `SELECT COUNT(*) AS count
         FROM character_resource_states
         WHERE character_id = ?`
      ).get(characterId)
    ).toEqual({ count: 0 });
    expect(
      db.prepare(
        `SELECT COUNT(*) AS count
         FROM event_log
         WHERE session_id = ?
           AND kind = 'character_state_reconciled'`
      ).get(session.sessionId)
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
        runNarration: async () => 'unused'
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

    await expect(registry.execute('list_characters', {})).resolves.toEqual([
      expect.objectContaining({
        id: matchingCharacterId,
        displayName: 'Tamsin Vale'
      })
    ]);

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
        runNarration: async () => 'unused'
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
         FROM character_resource_states
         WHERE character_id = ? AND resource_id = 'stamina'`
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
      db.prepare(
        `SELECT
           sheet_version AS sheetVersion,
           module_sheet_json AS moduleSheetJson
         FROM runtime_characters
         WHERE id = ?`
      ).get(characterId)
    ).toEqual(beforeCharacter);
    expect(
      db.prepare(
        `SELECT
           current_value AS currentValue,
           max_value AS maxValue
         FROM character_resource_states
         WHERE character_id = ? AND resource_id = 'stamina'`
      ).get(characterId)
    ).toEqual(beforeResource);
    expect(
      db.prepare(
        `SELECT COUNT(*) AS count
         FROM event_log
         WHERE session_id = ?
           AND kind = 'character_state_reconciled'`
      ).get(session.sessionId)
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
        runNarration: async () => 'unused'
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
        runNarration: async () => 'unused'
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
        runNarration: async () => 'unused'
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
        runNarration: async () => 'unused'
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
        runNarration: async () => 'unused'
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
    ).resolves.toEqual(
      expect.objectContaining({
        kind: 'spell',
        id: 'ember_dart'
      })
    );

    await expect(
      registry.execute('build_play_rules_bundle', {
        recipeId: 'starter_class_reference',
        focusRefs: [{ kind: 'class', id: 'fighter' }]
      })
    ).resolves.toEqual(
      expect.objectContaining({
        recipeId: 'starter_class_reference',
        focusRefs: [{ kind: 'class', id: 'fighter' }]
      })
    );
  }, 10000);
});
