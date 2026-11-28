import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { createLiveSession } from '../bootstrap';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import { SqliteCampaignRepository, SqliteSessionRepository } from '@storywarden/campaigns/testing';
import { createPersistentToolRegistry } from './persistent-tool-registry';
import { REPO_SYSTEMS_ROOT } from '@storywarden/game-systems/testing';
import { loadPinnedSystemModule, builtInAdvancementProviders } from '@storywarden/game-systems';
import { createScriptedAgentRuntime } from '@storywarden/core/testing';
import { cleanupTempDirs, createTempDir } from '../../testing/persistent-tool-registry-fixture';
import { testAppPaths } from '../../testing/app-paths';
import { closeToolRegistries, openToolRegistry } from '../../testing/tool-registries';

afterEach(closeToolRegistries);
afterEach(cleanupTempDirs);

function loadBundledSystem(systemId: string, systemVersion: string) {
  return loadPinnedSystemModule(
    REPO_SYSTEMS_ROOT,
    systemId,
    systemVersion,
    builtInAdvancementProviders
  );
}

describe('createPersistentToolRegistry', () => {
  it('uses the module the caller already loaded instead of loading it again', async () => {
    const dataDir = await createTempDir();
    const emptySystemsRoot = await createTempDir();
    const session = await createLiveSession(
      { OPENAI_API_KEY: 'test-key', CODEX_DM_DATA_DIR: dataDir },
      { ...testAppPaths, agentRuntime: createScriptedAgentRuntime().runtime }
    );
    const options = {
      campaignId: 'default-campaign',
      dataFile: path.join(dataDir, 'codex-dm.sqlite'),
      // Holds no modules, so the registry can only work with the module it is given.
      systemsRoot: emptySystemsRoot,
      systemId: 'example-fantasy',
      systemVersion: '0.2.0',
      sessionId: session.session.id
    };

    await expect(createPersistentToolRegistry(options)).rejects.toThrow(/ENOENT/);

    const registry = await openToolRegistry({
      ...options,
      system: loadBundledSystem('example-fantasy', '0.2.0')
    });

    await expect(registry.execute('list_characters', {})).resolves.toEqual({ characters: [] });
  });

  it('refuses a passed module whose id or version differs from the requested pin', async () => {
    const dataDir = await createTempDir();
    const session = await createLiveSession(
      { OPENAI_API_KEY: 'test-key', CODEX_DM_DATA_DIR: dataDir },
      { ...testAppPaths, agentRuntime: createScriptedAgentRuntime().runtime }
    );

    await expect(
      createPersistentToolRegistry({
        campaignId: 'default-campaign',
        dataFile: path.join(dataDir, 'codex-dm.sqlite'),
        systemsRoot: REPO_SYSTEMS_ROOT,
        systemId: 'example-fantasy',
        systemVersion: '0.2.0',
        sessionId: session.session.id,
        system: loadBundledSystem('dnd5e-basic', '1.0.0')
      })
    ).rejects.toThrow(
      'createPersistentToolRegistry was given the module dnd5e-basic@1.0.0, but registry requested example-fantasy@0.2.0'
    );
  });

  it('skips startup backfill for campaign characters outside the pinned module coordinates', async () => {
    const dataDir = await createTempDir();
    const session = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      { ...testAppPaths, agentRuntime: createScriptedAgentRuntime().runtime }
    );

    const { characterId } = session.characters.importTemplate('apprentice-scout');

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

    await openToolRegistry({
      campaignId: 'default-campaign',
      dataFile: path.join(dataDir, 'codex-dm.sqlite'),
      systemsRoot: REPO_SYSTEMS_ROOT,
      systemId: 'example-fantasy',
      systemVersion: '0.2.0',
      sessionId: session.session.id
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
        .get(session.session.id)
    ).toEqual({ count: 0 });
  });

  it('scopes registry character surfaces to the pinned module coordinates', async () => {
    const dataDir = await createTempDir();
    const session = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      { ...testAppPaths, agentRuntime: createScriptedAgentRuntime().runtime }
    );

    const mismatchedCharacterId = session.characters.importTemplate('apprentice-scout').characterId;

    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    db.prepare(
      `UPDATE runtime_characters
       SET system_module_version = '9.9.9'
       WHERE id = ?`
    ).run(mismatchedCharacterId);

    const matchingCharacterId = session.characters.importTemplate('apprentice-scout').characterId;

    const registry = await openToolRegistry({
      campaignId: 'default-campaign',
      dataFile: path.join(dataDir, 'codex-dm.sqlite'),
      systemsRoot: REPO_SYSTEMS_ROOT,
      systemId: 'example-fantasy',
      systemVersion: '0.2.0',
      sessionId: session.session.id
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

  it('fails fast when requested module coordinates do not match the campaign pin even if the requested module is missing', async () => {
    const dataDir = await createTempDir();
    const session = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      { ...testAppPaths, agentRuntime: createScriptedAgentRuntime().runtime }
    );

    const dataFile = path.join(dataDir, 'codex-dm.sqlite');

    await expect(
      createPersistentToolRegistry({
        campaignId: 'default-campaign',
        dataFile,
        systemsRoot: REPO_SYSTEMS_ROOT,
        systemId: 'example-fantasy',
        systemVersion: '9.9.9',
        sessionId: session.session.id
      })
    ).rejects.toThrow(
      /Campaign default-campaign is pinned to example-fantasy@0\.2\.0, but registry requested example-fantasy@9\.9\.9/
    );
  });

  it('rejects system module versions that escape the systems root', async () => {
    const dataDir = await createTempDir();
    const dataFile = path.join(dataDir, 'codex-dm.sqlite');
    const db = createDatabase(dataFile);
    runMigrations(db);
    db.close();

    await expect(
      createPersistentToolRegistry({
        campaignId: 'campaign-1',
        dataFile,
        systemsRoot: REPO_SYSTEMS_ROOT,
        systemId: 'example-fantasy',
        systemVersion: '../../outside',
        sessionId: 'session-1'
      })
    ).rejects.toThrow(/escapes systems root/);
  });

  it('fails fast when the requested campaign does not exist', async () => {
    const dataDir = await createTempDir();
    const session = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      { ...testAppPaths, agentRuntime: createScriptedAgentRuntime().runtime }
    );

    const dataFile = path.join(dataDir, 'codex-dm.sqlite');

    await expect(
      createPersistentToolRegistry({
        campaignId: 'missing-campaign',
        dataFile,
        systemsRoot: REPO_SYSTEMS_ROOT,
        systemId: 'example-fantasy',
        systemVersion: '0.2.0',
        sessionId: session.session.id
      })
    ).rejects.toThrow(/Missing campaign: missing-campaign/);
  });

  it('fails fast when the requested session belongs to a different campaign', async () => {
    const dataDir = await createTempDir();
    // Only seeds the default campaign and its session.
    const seed = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      { ...testAppPaths, agentRuntime: createScriptedAgentRuntime().runtime }
    );
    await seed.close();

    const dataFile = path.join(dataDir, 'codex-dm.sqlite');
    const db = createDatabase(dataFile);
    runMigrations(db);

    const campaigns = new SqliteCampaignRepository(db);
    const sessions = new SqliteSessionRepository(db);
    const otherCampaignId = campaigns.create({
      name: 'Other Campaign',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0'
    });
    const otherSessionId = sessions.create({
      campaignId: otherCampaignId,
      title: 'Other Session'
    });

    await expect(
      createPersistentToolRegistry({
        campaignId: 'default-campaign',
        dataFile,
        systemsRoot: REPO_SYSTEMS_ROOT,
        systemId: 'example-fantasy',
        systemVersion: '0.2.0',
        sessionId: otherSessionId
      })
    ).rejects.toThrow(
      new RegExp(
        `Session ${otherSessionId} belongs to campaign ${otherCampaignId}, but registry requested campaign default-campaign`
      )
    );
  });

  it('fails fast when the requested session does not exist', async () => {
    const dataDir = await createTempDir();
    // Only seeds the default campaign and its session.
    const seed = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      { ...testAppPaths, agentRuntime: createScriptedAgentRuntime().runtime }
    );
    await seed.close();

    const dataFile = path.join(dataDir, 'codex-dm.sqlite');

    await expect(
      createPersistentToolRegistry({
        campaignId: 'default-campaign',
        dataFile,
        systemsRoot: REPO_SYSTEMS_ROOT,
        systemId: 'example-fantasy',
        systemVersion: '0.2.0',
        sessionId: 'missing-session'
      })
    ).rejects.toThrow(/Missing session: missing-session/);
  });

  it('scopes compendium tools to the campaign pinned module pack', async () => {
    const dataDir = await createTempDir();
    const session = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      { ...testAppPaths, agentRuntime: createScriptedAgentRuntime().runtime }
    );

    const registry = await openToolRegistry({
      campaignId: 'default-campaign',
      dataFile: path.join(dataDir, 'codex-dm.sqlite'),
      systemsRoot: REPO_SYSTEMS_ROOT,
      systemId: 'example-fantasy',
      systemVersion: '0.2.0',
      sessionId: session.session.id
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
});
