import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import { expect } from '../../support/expect.js';
import { createLiveSession } from '../../../src/app/bootstrap.js';
import { createDatabase, runMigrations } from '../../../src/db/database.js';
import { promiseTry } from '../../../src/core/promise-try.js';
import { cleanupTempDirs, createTempDir } from './support.js';

afterEach(cleanupTempDirs);

describe('createLiveSession', () => {
  it('supports character import, creation draft, export, and reload commands', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        generateCharacterSuggestion: () =>
          Promise.resolve({
            narrative: { origin: 'Moss-road caravan child' },
            stepPrompt: 'Scout or Hedge Mage?',
            suggestedStepId: 'archetype'
          }),
        runNarration: () => Promise.resolve('unused')
      }
    );

    const importResult = await session.handleInput('/character import apprentice-scout');
    expect(importResult.output).toContain('Character imported');

    const createResult = await session.handleInput('/character create sharp-eyed traveler');
    expect(createResult.output).toContain('Scout or Hedge Mage?');

    const chooseResult = await session.handleInput('/character choose scout');
    expect(chooseResult.output).toContain('Ask where the character learned their craft.');

    const finishResult = await session.handleInput('/character choose Moss-road caravan child');
    expect(finishResult.output).toContain('Character draft completed:');

    const listResult = await session.handleInput('/character list');
    expect(listResult.output).toContain('Tamsin Vale');
    expect(listResult.output).toContain('Unnamed');

    const exportResult = await session.handleInput('/character export');
    expect(exportResult.output).toContain('.yaml');

    const exportPath = exportResult.output.split(': ').at(-1);

    if (!exportPath) {
      throw new Error('Expected export output to include a file path');
    }

    await fs.writeFile(
      exportPath,
      `identity:\n  name: Tamsin Vale\n  archetype: Scout\nnarrative:\n  origin: River watch\nmechanics:\n  core:\n    focus: awareness\n`,
      'utf8'
    );

    const reloadResult = await session.handleInput('/character reload');
    expect(reloadResult.output).toContain('Character reloaded');

    const reconciliationEvents = session
      .listEvents(100)
      .filter((event) => event.kind === 'character_state_reconciled');

    expect(reconciliationEvents).toHaveLength(3);
    expect(reconciliationEvents.map((event) => event.payload)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          trigger: 'imported',
          characterId: expect.any(String),
          initializedResources: ['stamina']
        }),
        expect.objectContaining({
          trigger: 'created',
          characterId: expect.any(String),
          initializedResources: ['stamina']
        }),
        expect.objectContaining({
          trigger: 'reloaded',
          characterId: expect.any(String)
        })
      ])
    );
  });

  it('scopes live-session character surfaces to the pinned module coordinates', async () => {
    let matchingCharacterId: string | null = null;
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: (input, context) =>
          promiseTry(() => {
            if (input === 'Check the scoped party.') {
              expect(context.contextPacket.party).toEqual([
                expect.objectContaining({
                  id: matchingCharacterId,
                  displayName: 'Mira'
                })
              ]);
            }

            return 'unused';
          })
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
    matchingCharacterId = secondImport.output.split(': ').at(-1) ?? null;

    if (!matchingCharacterId) {
      throw new Error('Expected second import output to include a character id');
    }

    const listResult = await session.handleInput('/character list');
    expect(listResult.output.split('\n')).toEqual(['Tamsin Vale: Scout | Border watch apprentice']);

    const checkpointResult = await session.handleInput('/checkpoint scoped-party');
    const checkpoint = db
      .prepare(
        `SELECT snapshot_json AS snapshotJson
         FROM checkpoints
         WHERE id = ?`
      )
      .get(checkpointResult.checkpoint?.id) as { snapshotJson: string };
    expect(JSON.parse(checkpoint.snapshotJson)).toMatchObject({
      party: [
        {
          id: matchingCharacterId,
          displayName: 'Tamsin Vale'
        }
      ]
    });

    const exportResult = await session.handleInput('/character export');
    const exportPath = exportResult.output.split(': ').at(-1);

    expect(exportPath).toContain(`${matchingCharacterId}.yaml`);

    if (!exportPath) {
      throw new Error('Expected export output to include a file path');
    }

    await fs.writeFile(
      exportPath,
      `identity:\n  name: Mira\n  archetype: Scout\nnarrative:\n  origin: River watch\nmechanics:\n  core:\n    focus: awareness\n`,
      'utf8'
    );

    const reloadResult = await session.handleInput('/character reload');
    expect(reloadResult.output).toBe('Character reloaded: Mira');

    await session.handleInput('Check the scoped party.');
  });

  it('rolls back imported character writes when reconciliation audit append fails', async () => {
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
    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);

    db.exec(`
      CREATE TRIGGER abort_character_reconciled_event
      BEFORE INSERT ON event_log
      WHEN NEW.kind = 'character_state_reconciled'
      BEGIN
        SELECT RAISE(FAIL, 'event log unavailable');
      END;
    `);

    await expect(session.handleInput('/character import apprentice-scout')).rejects.toThrow(
      /event log unavailable/
    );

    expect(db.prepare('SELECT COUNT(*) AS count FROM runtime_characters').get()).toEqual({
      count: 0
    });
    expect(
      db.prepare('SELECT COUNT(*) AS count FROM runtime_subject_resource_states').get()
    ).toEqual({
      count: 0
    });
    expect(
      db
        .prepare(
          `SELECT COUNT(*) AS count
         FROM event_log
         WHERE session_id = ?
           AND kind IN ('character_imported', 'character_state_reconciled')`
        )
        .get(session.sessionId)
    ).toEqual({
      count: 0
    });
  });

  it('rolls back completed draft writes when reconciliation audit append fails', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        generateCharacterSuggestion: () =>
          Promise.resolve({
            narrative: { origin: 'Moss-road caravan child' },
            stepPrompt: 'Scout or Hedge Mage?',
            suggestedStepId: 'archetype'
          }),
        runNarration: () => Promise.resolve('unused')
      }
    );
    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);

    await session.handleInput('/character create sharp-eyed traveler');
    await session.handleInput('/character choose scout');

    db.exec(`
      CREATE TRIGGER abort_character_reconciled_event
      BEFORE INSERT ON event_log
      WHEN NEW.kind = 'character_state_reconciled'
      BEGIN
        SELECT RAISE(FAIL, 'event log unavailable');
      END;
    `);

    await expect(session.handleInput('/character choose Moss-road caravan child')).rejects.toThrow(
      /event log unavailable/
    );

    expect(db.prepare('SELECT COUNT(*) AS count FROM runtime_characters').get()).toEqual({
      count: 0
    });
    expect(
      db.prepare('SELECT COUNT(*) AS count FROM runtime_subject_resource_states').get()
    ).toEqual({
      count: 0
    });
    expect(
      db
        .prepare(
          `SELECT COUNT(*) AS count
         FROM event_log
         WHERE session_id = ?
           AND kind IN ('character_created', 'character_state_reconciled')`
        )
        .get(session.sessionId)
    ).toEqual({
      count: 0
    });
    expect(
      db
        .prepare(
          `SELECT COUNT(*) AS count
         FROM event_log
         WHERE session_id = ?
           AND kind = 'character_creation_started'`
        )
        .get(session.sessionId)
    ).toEqual({
      count: 1
    });
  });

  it('reconciles existing campaign characters into runtime state on startup without spamming repeat events', async () => {
    const dataDir = await createTempDir();
    let characterId = '';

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
    characterId = importResult.output.split(': ').at(-1) ?? '';
    expect(characterId).toBeTruthy();

    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    db.prepare(
      `DELETE FROM runtime_subject_resource_states
       WHERE subject_kind = 'character' AND subject_id = ?`
    ).run(characterId);

    const restartedSession = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: async (_input, _context, helpers) => {
          const runtimeState = (await helpers.registry.execute('get_character_runtime_state', {
            characterId
          })) as {
            resources: Array<{ resourceId: string; currentValue: number; maxValue: number }>;
          };

          expect(runtimeState.resources).toEqual([
            expect.objectContaining({
              resourceId: 'stamina',
              currentValue: 6,
              maxValue: 6
            })
          ]);

          return 'startup reconciled';
        }
      }
    );

    const startupEventsAfterFirstRestart = restartedSession
      .listEvents(100)
      .filter(
        (event) =>
          event.kind === 'character_state_reconciled' &&
          (event.payload as { trigger?: string }).trigger === 'startup'
      );

    expect(startupEventsAfterFirstRestart).toEqual([
      expect.objectContaining({
        payload: expect.objectContaining({
          characterId,
          trigger: 'startup',
          initializedResources: ['stamina'],
          clampedResources: [],
          maxValueChangedResources: [],
          visibilityChangedResources: []
        })
      })
    ]);

    await expect(restartedSession.handleInput('Check runtime state.')).resolves.toEqual({
      output: 'startup reconciled'
    });

    const secondRestart = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: () => Promise.resolve('unchanged')
      }
    );

    expect(
      secondRestart
        .listEvents(100)
        .filter(
          (event) =>
            event.kind === 'character_state_reconciled' &&
            (event.payload as { trigger?: string }).trigger === 'startup'
        )
    ).toHaveLength(1);
  });

  it('skips startup reconciliation for campaign characters outside the active module version', async () => {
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
    const characterId = importResult.output.split(': ').at(-1) ?? '';
    expect(characterId).toBeTruthy();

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

    const restartedSession = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: () => Promise.resolve('unchanged')
      }
    );

    expect(
      restartedSession
        .listEvents(100)
        .filter(
          (event) =>
            event.kind === 'character_state_reconciled' &&
            (event.payload as { characterId?: string; trigger?: string }).characterId ===
              characterId &&
            (event.payload as { trigger?: string }).trigger === 'startup'
        )
    ).toEqual([]);
    expect(
      db
        .prepare(
          `SELECT COUNT(*) AS count
         FROM runtime_subject_resource_states
         WHERE subject_kind = 'character' AND subject_id = ?`
        )
        .get(characterId)
    ).toEqual({
      count: 0
    });
  });
});
