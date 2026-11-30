import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import { z } from 'zod';
import { expect } from '@storywarden/shared/testing';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import { REPO_SYSTEMS_ROOT } from '@storywarden/game-systems/testing';
import { createScriptedAgentRuntime } from '@storywarden/core/testing';
import {
  createCapabilityEnabledSystem,
  createLiveSession,
  testAppPaths
} from '@storywarden/play/testing';
import { cleanupTempDirs, createTempDir } from './testing/session-fixture';
import { closeToolRegistries, connectHostTools, openSessionTools } from './testing/tool-registries';

afterEach(closeToolRegistries);
afterEach(cleanupTempDirs);

const checkpointSaved = z.object({ checkpointId: z.string() });

/** A cleric whose sheet carries the advancement that an advancement-derived-state module reads. */
const SEREN_TEMPLATE = `identity:
  name: Seren
  archetype: Cleric
narrative:
  origin: Temple watch
mechanics:
  core:
    focus: lore
  advancement:
    tracks: []
`;
const storedCheckpoint = z.object({ snapshotJson: z.string() });

/** A TUI live session of the default `example-fantasy` campaign with the apprentice scout in it. */
async function openScoutCampaign() {
  const dataDir = await createTempDir();
  const session = await createLiveSession(
    { STORYWARDEN_DATA_DIR: dataDir },
    { ...testAppPaths, agentRuntime: createScriptedAgentRuntime().runtime }
  );
  const { characterId } = await session.characters.importTemplate('apprentice-scout');

  return { dataDir, dataFile: path.join(dataDir, 'storywarden.sqlite'), session, characterId };
}

describe('the session a connection opens, on the pinned module', () => {
  it('loads the pinned module from the systems root it is given', async () => {
    const { dataFile } = await openScoutCampaign();
    const emptySystemsRoot = await createTempDir();

    await expect(
      (await connectHostTools({ dataFile, systemsRoot: emptySystemsRoot })).execute(
        'choose_campaign',
        { campaignId: 'default-campaign' }
      )
    ).rejects.toThrow('Installed system not found: example-fantasy@0.2.0');

    const tools = await openSessionTools({
      campaignId: 'default-campaign',
      dataFile,
      systemsRoot: REPO_SYSTEMS_ROOT
    });

    await expect(tools.execute('list_characters', {})).resolves.toEqual({
      characters: [expect.objectContaining({ displayName: 'Tamsin Vale' })]
    });
  });

  it("serves the default lookup of the pinned module's provider, from the systems root it is given", async () => {
    const dataDir = await createTempDir();
    const systemsRoot = path.join(dataDir, 'systems');
    const { systemId, systemVersion } = await createCapabilityEnabledSystem(systemsRoot);
    const tools = await connectHostTools({
      dataFile: path.join(dataDir, 'storywarden.sqlite'),
      systemsRoot
    });

    await tools.execute('create_campaign', {
      systemId,
      systemVersion,
      name: 'Derived State Campaign',
      playMode: 'solo'
    });
    // A template of the data library, with the advancement the module's provider compiles.
    const libraryRoot = path.join(dataDir, 'characters', 'library', systemId);
    await fs.mkdir(libraryRoot, { recursive: true });
    await fs.writeFile(path.join(libraryRoot, 'seren.yaml'), SEREN_TEMPLATE, 'utf8');
    // The import compiles the character's derived state through the provider's default lookup.
    await tools.execute('import_character', { templateId: 'seren' });
    await tools.execute('open_session', {});

    await expect(tools.execute('list_characters', {})).resolves.toEqual({
      characters: [expect.objectContaining({ displayName: 'Seren' })]
    });
    // The module comes from the systems root of the paths, not the repository's.
    await expect(
      tools.execute('get_compendium_entry', { kind: 'creature', idOrName: 'Wolf' })
    ).resolves.toMatchObject({ entry: { kind: 'creature', id: 'wolf' } });
  });

  it("scopes the session tools' characters to the pinned module coordinates", async () => {
    const { dataFile, session, characterId: mismatchedCharacterId } = await openScoutCampaign();
    const db = createDatabase(dataFile);
    runMigrations(db);
    db.prepare(`UPDATE runtime_characters SET system_module_version = '9.9.9' WHERE id = ?`).run(
      mismatchedCharacterId
    );
    const matchingCharacterId = (await session.characters.importTemplate('apprentice-scout'))
      .characterId;

    const tools = await openSessionTools({
      campaignId: 'default-campaign',
      dataFile,
      systemsRoot: REPO_SYSTEMS_ROOT
    });

    await expect(tools.execute('list_characters', {})).resolves.toEqual({
      characters: [expect.objectContaining({ id: matchingCharacterId, displayName: 'Tamsin Vale' })]
    });
    await expect(
      tools.execute('export_character_yaml', { characterId: mismatchedCharacterId })
    ).rejects.toThrow(/Character not found/);
    await expect(
      tools.execute('reload_character_yaml', { characterId: mismatchedCharacterId })
    ).rejects.toThrow(/Character not found/);

    const { checkpointId } = checkpointSaved.parse(
      await tools.execute('save_checkpoint', { label: 'registry-scoped' })
    );
    const { snapshotJson } = storedCheckpoint.parse(
      db
        .prepare('SELECT snapshot_json AS snapshotJson FROM checkpoints WHERE id = ?')
        .get(checkpointId)
    );

    expect(JSON.parse(snapshotJson)).toMatchObject({
      party: [{ id: matchingCharacterId, displayName: 'Tamsin Vale' }]
    });
    db.close();
  });

  it("scopes the compendium tools to the campaign's pinned module pack", async () => {
    const { dataFile } = await openScoutCampaign();
    const tools = await openSessionTools({
      campaignId: 'default-campaign',
      dataFile,
      systemsRoot: REPO_SYSTEMS_ROOT
    });

    await expect(
      tools.execute('get_compendium_entry', { kind: 'spell', idOrName: 'Ember Dart' })
    ).resolves.toEqual({ entry: expect.objectContaining({ kind: 'spell', id: 'ember_dart' }) });
    await expect(
      tools.execute('build_play_rules_bundle', {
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
