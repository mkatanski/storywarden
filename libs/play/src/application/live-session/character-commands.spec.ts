import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { createLiveSession } from '../../testing/live-session';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import { createScriptedAgentRuntime } from '@storywarden/core/testing';
import { parseGmInput } from '../../testing/gm-input';
import { cleanupTempDirs, createTempDir } from '../../testing/live-session-fixture';
import { testAppPaths } from '../../testing/app-paths';

afterEach(cleanupTempDirs);

describe('createLiveSession', () => {
  it('imports, creates, exports and reloads characters through the handle, recording their events', async () => {
    const dataDir = await createTempDir();
    const session = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        STORYWARDEN_DATA_DIR: dataDir
      },
      {
        ...testAppPaths,
        generateCharacterSuggestion: () =>
          Promise.resolve({
            narrative: { origin: 'Moss-road caravan child' },
            stepPrompt: 'Scout or Hedge Mage?',
            suggestedStepId: 'archetype'
          }),
        agentRuntime: createScriptedAgentRuntime().runtime
      }
    );

    const eventsOfKind = (kind: string) =>
      session.listEvents(100).filter((event) => event.kind === kind);
    const { characterId: importedId } = await session.characters.importTemplate('apprentice-scout');

    expect(eventsOfKind('character_imported').map((event) => event.payload)).toEqual([
      { characterId: importedId, templateId: 'apprentice-scout' }
    ]);

    const draft = await session.characters.startDraft('sharp-eyed traveler');
    expect(draft).toEqual({
      draftId: expect.any(String),
      currentStepId: 'archetype',
      nextPrompt: expect.stringContaining('Scout or Hedge Mage?'),
      options: [
        { id: 'scout', label: 'Scout' },
        { id: 'hedge-mage', label: 'Hedge Mage' }
      ]
    });
    expect(session.characters.activeDraft()).toEqual(draft);
    expect(eventsOfKind('character_creation_started').map((event) => event.payload)).toEqual([
      { currentStepId: 'archetype', draftId: draft.draftId }
    ]);

    await expect(session.characters.choose('scout')).resolves.toEqual({
      ok: true,
      value: {
        status: 'continued',
        draft: expect.objectContaining({
          draftId: draft.draftId,
          nextPrompt: expect.stringContaining('Ask where the character learned their craft.')
        })
      }
    });

    const finished = await session.characters.choose('Moss-road caravan child');
    if (!finished.ok || finished.value.status !== 'completed') {
      throw new Error('Expected the draft to complete');
    }
    const createdId = finished.value.characterId;

    expect(session.characters.activeDraft()).toBeNull();
    expect(eventsOfKind('character_created').map((event) => event.payload)).toEqual([
      { characterId: createdId, draftId: draft.draftId }
    ]);
    expect((await session.characters.list()).map((entry) => [entry.id, entry.displayName])).toEqual(
      expect.arrayContaining([
        [importedId, 'Tamsin Vale'],
        [createdId, 'Unnamed']
      ])
    );

    const exported = await session.characters.exportFirst();
    if (!exported.ok) {
      throw new Error('Expected a character to export');
    }
    const { characterId: exportedId, filePath: exportPath } = exported.value;

    expect(exportPath).toContain(`${exportedId}.yaml`);
    expect(eventsOfKind('character_exported').map((event) => event.payload)).toEqual([
      { characterId: exportedId, filePath: exportPath }
    ]);

    await fs.writeFile(
      exportPath,
      `identity:\n  name: Tamsin Vale\n  archetype: Scout\nnarrative:\n  origin: River watch\nmechanics:\n  core:\n    focus: awareness\n`,
      'utf8'
    );

    expect(await session.characters.reloadFirst()).toEqual({
      ok: true,
      value: {
        characterId: exportedId,
        displayName: 'Tamsin Vale',
        itemsMovedToCarried: [],
        removedPreparedPowers: []
      }
    });
    expect(eventsOfKind('character_reloaded').map((event) => event.payload)).toEqual([
      { characterId: exportedId }
    ]);

    const reconciliationEvents = session
      .listEvents(100)
      .filter((event) => event.kind === 'character_state_reconciled');

    expect(reconciliationEvents).toHaveLength(3);
    expect(reconciliationEvents.map((event) => event.payload)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          trigger: 'imported',
          characterId: importedId,
          initializedResources: ['stamina']
        }),
        expect.objectContaining({
          trigger: 'created',
          characterId: createdId,
          initializedResources: ['stamina']
        }),
        expect.objectContaining({
          trigger: 'reloaded',
          characterId: exportedId
        })
      ])
    );
  });

  it('scopes live-session character surfaces to the pinned module coordinates', async () => {
    const dataDir = await createTempDir();
    const scripted = createScriptedAgentRuntime();
    const session = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        STORYWARDEN_DATA_DIR: dataDir
      },
      { ...testAppPaths, agentRuntime: scripted.runtime }
    );

    const { characterId: mismatchedCharacterId } =
      await session.characters.importTemplate('apprentice-scout');

    const db = createDatabase(path.join(dataDir, 'storywarden.sqlite'));
    runMigrations(db);
    db.prepare(
      `UPDATE runtime_characters
       SET system_module_version = '9.9.9'
       WHERE id = ?`
    ).run(mismatchedCharacterId);

    const scopedCharacterId = (await session.characters.importTemplate('apprentice-scout'))
      .characterId;

    expect(await session.characters.list()).toEqual([
      expect.objectContaining({
        id: scopedCharacterId,
        displayName: 'Tamsin Vale',
        summary: ['Scout', 'Border watch apprentice']
      })
    ]);

    const checkpointResult = await session.saveCheckpoint('scoped-party');
    expect(checkpointResult).toEqual({ id: expect.any(String), label: 'scoped-party' });
    const checkpoint = db
      .prepare(
        `SELECT snapshot_json AS snapshotJson
         FROM checkpoints
         WHERE id = ?`
      )
      .get(checkpointResult.id) as { snapshotJson: string };
    expect(JSON.parse(checkpoint.snapshotJson)).toMatchObject({
      party: [
        {
          id: scopedCharacterId,
          displayName: 'Tamsin Vale'
        }
      ]
    });

    const exportResult = await session.characters.exportFirst();
    if (!exportResult.ok) {
      throw new Error('Expected a character to export');
    }
    const exportPath = exportResult.value.filePath;

    expect(exportResult.value.characterId).toBe(scopedCharacterId);
    expect(exportPath).toContain(`${scopedCharacterId}.yaml`);

    await fs.writeFile(
      exportPath,
      `identity:\n  name: Mira\n  archetype: Scout\nnarrative:\n  origin: River watch\nmechanics:\n  core:\n    focus: awareness\n`,
      'utf8'
    );

    expect(await session.characters.reloadFirst()).toEqual({
      ok: true,
      value: {
        characterId: scopedCharacterId,
        displayName: 'Mira',
        itemsMovedToCarried: [],
        removedPreparedPowers: []
      }
    });

    let partyInTurn: unknown;
    scripted.queueRuns(({ input }) => {
      partyInTurn = parseGmInput(input).packet.party;

      return 'unused';
    });

    await session.runGmTurn('Check the scoped party.');

    expect(partyInTurn).toEqual([
      expect.objectContaining({
        id: scopedCharacterId,
        displayName: 'Mira'
      })
    ]);
  });

  it('rolls back imported character writes when reconciliation audit append fails', async () => {
    const dataDir = await createTempDir();
    const session = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        STORYWARDEN_DATA_DIR: dataDir
      },
      { ...testAppPaths, agentRuntime: createScriptedAgentRuntime().runtime }
    );
    const db = createDatabase(path.join(dataDir, 'storywarden.sqlite'));
    runMigrations(db);

    db.exec(`
      CREATE TRIGGER abort_character_reconciled_event
      BEFORE INSERT ON event_log
      WHEN NEW.kind = 'character_state_reconciled'
      BEGIN
        SELECT RAISE(FAIL, 'event log unavailable');
      END;
    `);

    await expect(session.characters.importTemplate('apprentice-scout')).rejects.toThrow(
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
        .get(session.session.id)
    ).toEqual({
      count: 0
    });
  });

  it('rolls back completed draft writes when reconciliation audit append fails', async () => {
    const dataDir = await createTempDir();
    const session = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        STORYWARDEN_DATA_DIR: dataDir
      },
      {
        ...testAppPaths,
        generateCharacterSuggestion: () =>
          Promise.resolve({
            narrative: { origin: 'Moss-road caravan child' },
            stepPrompt: 'Scout or Hedge Mage?',
            suggestedStepId: 'archetype'
          }),
        agentRuntime: createScriptedAgentRuntime().runtime
      }
    );
    const db = createDatabase(path.join(dataDir, 'storywarden.sqlite'));
    runMigrations(db);

    await session.characters.startDraft('sharp-eyed traveler');
    await session.characters.choose('scout');

    db.exec(`
      CREATE TRIGGER abort_character_reconciled_event
      BEFORE INSERT ON event_log
      WHEN NEW.kind = 'character_state_reconciled'
      BEGIN
        SELECT RAISE(FAIL, 'event log unavailable');
      END;
    `);

    await expect(session.characters.choose('Moss-road caravan child')).rejects.toThrow(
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
        .get(session.session.id)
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
        .get(session.session.id)
    ).toEqual({
      count: 1
    });
  });

  it('reconciles existing campaign characters into runtime state on startup without spamming repeat events', async () => {
    const dataDir = await createTempDir();

    const session = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        STORYWARDEN_DATA_DIR: dataDir
      },
      { ...testAppPaths, agentRuntime: createScriptedAgentRuntime().runtime }
    );

    const { characterId } = await session.characters.importTemplate('apprentice-scout');
    expect(characterId).toBeTruthy();

    const db = createDatabase(path.join(dataDir, 'storywarden.sqlite'));
    runMigrations(db);
    db.prepare(
      `DELETE FROM runtime_subject_resource_states
       WHERE subject_kind = 'character' AND subject_id = ?`
    ).run(characterId);

    const restartScripted = createScriptedAgentRuntime();
    const restartedSession = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        STORYWARDEN_DATA_DIR: dataDir
      },
      { ...testAppPaths, agentRuntime: restartScripted.runtime }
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

    restartScripted.queueRuns({
      toolCalls: [
        {
          name: 'get_runtime_state',
          arguments: { subject: { kind: 'character', id: characterId } }
        }
      ],
      reply: 'startup reconciled'
    });

    await expect(restartedSession.runGmTurn('Check runtime state.')).resolves.toEqual({
      text: 'startup reconciled'
    });
    expect(restartScripted.toolCalls).toEqual([
      expect.objectContaining({
        name: 'get_runtime_state',
        result: expect.objectContaining({
          resources: [
            expect.objectContaining({
              resourceId: 'stamina',
              currentValue: 6,
              maxValue: 6
            })
          ]
        })
      })
    ]);

    const secondRestart = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        STORYWARDEN_DATA_DIR: dataDir
      },
      { ...testAppPaths, agentRuntime: createScriptedAgentRuntime().runtime }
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
    const session = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        STORYWARDEN_DATA_DIR: dataDir
      },
      { ...testAppPaths, agentRuntime: createScriptedAgentRuntime().runtime }
    );

    const { characterId } = await session.characters.importTemplate('apprentice-scout');
    expect(characterId).toBeTruthy();

    const db = createDatabase(path.join(dataDir, 'storywarden.sqlite'));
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

    const restartedSession = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        STORYWARDEN_DATA_DIR: dataDir
      },
      { ...testAppPaths, agentRuntime: createScriptedAgentRuntime().runtime }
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
