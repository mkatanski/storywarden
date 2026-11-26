import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import { expect } from '../../support/expect.js';
import { createLiveSession } from '../../../src/app/bootstrap.js';
import { createDatabase, runMigrations } from '../../../src/db/database.js';
import { createPersistentToolRegistry } from '../../../src/engine/persistent-tool-registry.js';
import { cleanupTempDirs, createTempDir } from './support.js';

afterEach(cleanupTempDirs);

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
      subject: { kind: 'character', id: characterId },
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
});
