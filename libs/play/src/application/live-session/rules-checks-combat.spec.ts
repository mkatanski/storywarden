import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { parseGmInput, type ParsedContextPacket } from '../../testing/gm-input';
import { createScriptedAgentRuntime, drizzleDatabaseOn } from '@storywarden/core/testing';
import { createLiveSession } from '../../testing/live-session';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import { DrizzleCampaignRepository } from '@storywarden/campaigns/testing';
import { DrizzleEventLogRepository, DrizzleTurnRepository } from '@storywarden/audit/testing';
import { cleanupTempDirs, createTempDir } from '../../testing/live-session-fixture';
import { testAppPaths } from '../../testing/app-paths';

afterEach(cleanupTempDirs);

describe('createLiveSession', () => {
  it("persists resolution_resolved events from the live registry, in the GM's turn", async () => {
    const dataDir = await createTempDir();
    const scripted = createScriptedAgentRuntime();
    const session = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        STORYWARDEN_DATA_DIR: dataDir
      },
      { ...testAppPaths, agentRuntime: scripted.runtime }
    );
    scripted.queueRuns({
      toolCalls: [
        {
          name: 'resolve_check',
          arguments: {
            profileId: 'stealth',
            actorSubject: { kind: 'character', id: 'pc-1' },
            actor: { source: 'hidden_roll', seed: 7 },
            target: {
              kind: 'dc',
              value: 12,
              visibility: 'hidden'
            }
          }
        }
      ],
      reply: 'resolved'
    });

    const db = createDatabase(path.join(dataDir, 'storywarden.sqlite'));
    runMigrations(db);
    db.prepare(
      `
        INSERT INTO runtime_characters (
          id,
          campaign_id,
          system_module_id,
          system_module_version,
          kind,
          sheet_version,
          module_sheet_json,
          derived_cache_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `
    ).run(
      'pc-1',
      'default-campaign',
      'example-fantasy',
      '0.2.0',
      'player',
      1,
      '{}',
      JSON.stringify({
        checks: {
          stealth: { total: 5 }
        }
      })
    );

    await expect(session.runGmTurn('Test the lock.')).resolves.toEqual({
      text: 'resolved'
    });

    const events = new DrizzleEventLogRepository(drizzleDatabaseOn(db)).listOwnerAudit(
      session.session.id
    );
    const turn = new DrizzleTurnRepository(drizzleDatabaseOn(db)).getLatestForSession(
      session.session.id
    );

    // A hidden check rolled during a GM turn belongs to that turn, so its audit can name the turn.
    expect(turn?.id).toEqual(expect.any(String));
    expect(events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'resolution_resolved',
          visibility: 'gm_hidden',
          turnId: turn?.id,
          policyVersionId: turn?.policyVersionId
        })
      ])
    );
  });

  it('supports passive resolution through the live registry without changing tool names', async () => {
    const dataDir = await createTempDir();
    let result: Record<string, unknown> | undefined;
    const scripted = createScriptedAgentRuntime();
    scripted.queueRuns(async ({ callTool }) => {
      result = await callTool('resolve_check', {
        profileId: 'stealth',
        actorSubject: { kind: 'character', id: 'pc-1' },
        actor: {
          source: 'passive',
          reasonCode: 'passive_threshold_met'
        },
        target: {
          kind: 'dc',
          value: 14,
          visibility: 'hidden'
        }
      });

      return 'passive-ok';
    });
    const session = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        STORYWARDEN_DATA_DIR: dataDir
      },
      { ...testAppPaths, agentRuntime: scripted.runtime }
    );

    const db = createDatabase(path.join(dataDir, 'storywarden.sqlite'));
    runMigrations(db);
    db.prepare(
      `
        INSERT INTO runtime_characters (
          id,
          campaign_id,
          system_module_id,
          system_module_version,
          kind,
          sheet_version,
          module_sheet_json,
          derived_cache_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `
    ).run(
      'pc-1',
      'default-campaign',
      'example-fantasy',
      '0.2.0',
      'player',
      1,
      '{}',
      JSON.stringify({
        checks: {
          stealth: {
            total: 5,
            passive: 15
          }
        }
      })
    );

    await expect(session.runGmTurn('Search the room carefully.')).resolves.toEqual({
      text: 'passive-ok'
    });
    expect(result).toMatchObject({
      sourceOfResolution: 'passive',
      classification: 'success'
    });
  });

  it('rejects resolution characters outside the active campaign or pinned module version', async () => {
    const dataDir = await createTempDir();
    const session = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        STORYWARDEN_DATA_DIR: dataDir
      },
      {
        ...testAppPaths,
        agentRuntime: createScriptedAgentRuntime({
          respond: async ({ input, callTool }) => {
            const actorCharacterId =
              parseGmInput(input).request === 'wrong campaign'
                ? 'pc-other-campaign'
                : 'pc-other-version';

            await callTool('resolve_check', {
              profileId: 'stealth',
              actorSubject: { kind: 'character', id: actorCharacterId },
              actor: { source: 'rolled', seed: 7 },
              target: {
                kind: 'dc',
                value: 12,
                visibility: 'public'
              }
            });

            return 'resolved';
          }
        }).runtime
      }
    );

    const db = createDatabase(path.join(dataDir, 'storywarden.sqlite'));
    runMigrations(db);
    const drizzle = drizzleDatabaseOn(db);
    const campaigns = new DrizzleCampaignRepository(drizzle);
    const turns = new DrizzleTurnRepository(drizzle);

    campaigns.ensure({
      id: 'other-campaign',
      name: 'Other Campaign',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0',
      locale: 'en',
      activePolicyVersion: 1
    });

    const insertRuntimeCharacter = db.prepare(
      `
        INSERT INTO runtime_characters (
          id,
          campaign_id,
          system_module_id,
          system_module_version,
          kind,
          sheet_version,
          module_sheet_json,
          derived_cache_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `
    );

    insertRuntimeCharacter.run(
      'pc-other-campaign',
      'other-campaign',
      'example-fantasy',
      '0.2.0',
      'player',
      1,
      '{}',
      JSON.stringify({
        checks: {
          stealth: { total: 5 }
        }
      })
    );
    insertRuntimeCharacter.run(
      'pc-other-version',
      'default-campaign',
      'example-fantasy',
      '9.9.9',
      'player',
      1,
      '{}',
      JSON.stringify({
        checks: {
          stealth: { total: 5 }
        }
      })
    );

    // A tool that fails inside the run fails the turn and marks it failed.
    await expect(session.runGmTurn('wrong campaign')).rejects.toThrow(
      'Resolution character not found: pc-other-campaign'
    );
    expect(turns.getLatestForSession(session.session.id)).toMatchObject({
      status: 'failed',
      gmResponseEventId: null
    });
    await expect(session.runGmTurn('wrong version')).rejects.toThrow(
      'Resolution character not found: pc-other-version'
    );
    expect(turns.getLatestForSession(session.session.id)).toMatchObject({
      status: 'failed',
      gmResponseEventId: null
    });
  });

  it('persists combat state separately from scene and links mirrored progression events to the narrative turn', async () => {
    const dataDir = await createTempDir();
    let characterId = '';
    const packets: ParsedContextPacket[] = [];
    const scripted = createScriptedAgentRuntime();
    scripted.queueRuns(async ({ input, callTool }) => {
      packets.push(parseGmInput(input).packet);

      await callTool('start_combat', {
        encounterId: 'enc_1',
        counterKey: 'round',
        combatants: [
          {
            combatantId: characterId,
            displayName: 'Tamsin Vale',
            subject: { kind: 'character', id: characterId },
            sideKey: 'party'
          }
        ],
        initiativeOrder: [
          {
            combatantId: characterId,
            rank: 1,
            score: 14
          }
        ],
        activeCombatantId: characterId
      });
      await callTool('advance_time', {
        unit: 'minute',
        amount: 10
      });
      await callTool('start_rest', {
        restStateId: 'rest_1',
        restKindId: 'breather',
        subjects: [{ kind: 'character', id: characterId }]
      });

      return 'Combat updated';
    });

    const session = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        STORYWARDEN_DATA_DIR: dataDir
      },
      { ...testAppPaths, agentRuntime: scripted.runtime }
    );

    characterId = (await session.characters.importTemplate('apprentice-scout')).characterId;
    expect(characterId).toBeTruthy();

    await expect(session.runGmTurn('Start combat, then rest.')).resolves.toEqual({
      text: 'Combat updated'
    });
    expect(packets[0]?.scene.locationId).toBe('camp');
    expect(packets[0]?.cadence.activeEncounter).toBeNull();

    const progressionEvents = session
      .listEvents(100)
      .filter((event) => event.kind === 'progression_committed');

    expect(progressionEvents).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          turnId: expect.any(String),
          policyVersionId: 1
        })
      ])
    );

    const restartedSession = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        STORYWARDEN_DATA_DIR: dataDir
      },
      {
        ...testAppPaths,
        agentRuntime: createScriptedAgentRuntime({
          respond: ({ input }) => {
            packets.push(parseGmInput(input).packet);

            return 'Loaded combat state';
          }
        }).runtime
      }
    );

    await expect(restartedSession.runGmTurn('What is active?')).resolves.toEqual({
      text: 'Loaded combat state'
    });
    expect(packets).toHaveLength(2);
    expect(packets[1]?.scene.locationId).toBe('camp');
    expect(packets[1]?.cadence).toMatchObject({
      activeEncounter: {
        encounterId: 'enc_1',
        activeTurnNumber: 1
      },
      activeRest: {
        restKindId: 'breather',
        status: 'in_progress'
      }
    });
  });

  it('keeps searchRules pack-scoped after compendium indexing is enabled', async () => {
    const dataDir = await createTempDir();
    const session = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        STORYWARDEN_DATA_DIR: dataDir
      },
      { ...testAppPaths, agentRuntime: createScriptedAgentRuntime().runtime }
    );

    await expect(session.searchRules('initiative')).resolves.toEqual({ title: 'Initiative' });
    await expect(session.searchRules('zzqx-no-such-rule')).resolves.toBeNull();

    expect(
      session
        .listEvents(20)
        .filter((event) => event.kind === 'rules_lookup')
        .map((event) => event.payload)
    ).toEqual([{ query: 'initiative' }, { query: 'zzqx-no-such-rule' }]);
  });

  it("logs a rules lookup of the GM's turn in that turn, and one outside a turn in none", async () => {
    const dataDir = await createTempDir();
    const scripted = createScriptedAgentRuntime();
    const session = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        STORYWARDEN_DATA_DIR: dataDir
      },
      { ...testAppPaths, agentRuntime: scripted.runtime }
    );
    scripted.queueRuns({
      toolCalls: [{ name: 'lookup_rules', arguments: { query: 'initiative' } }],
      reply: 'looked up'
    });

    await expect(session.runGmTurn('Who acts first?')).resolves.toEqual({ text: 'looked up' });
    await expect(session.searchRules('initiative')).resolves.toEqual({ title: 'Initiative' });

    const db = createDatabase(path.join(dataDir, 'storywarden.sqlite'));
    const turn = new DrizzleTurnRepository(drizzleDatabaseOn(db)).getLatestForSession(
      session.session.id
    );

    expect(
      session
        .listEvents(20)
        .filter((event) => event.kind === 'rules_lookup')
        .map((event) => [event.turnId, event.policyVersionId])
    ).toEqual([
      [turn?.id, turn?.policyVersionId],
      [null, null]
    ]);
    db.close();
  });
});
