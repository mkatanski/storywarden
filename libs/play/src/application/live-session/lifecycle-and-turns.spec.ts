import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import { defined, expect } from '@storywarden/shared/testing';
import { createLiveSession } from '../../testing/live-session';
import { CodexRuntime } from '@storywarden/core/ai';
import { loadConfig } from '@storywarden/core/config';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import {
  DrizzleCampaignRepository,
  DrizzleSessionRepository
} from '@storywarden/campaigns/testing';
import { DrizzleCharacterRepository } from '@storywarden/characters/testing';
import {
  DrizzleNarrativeConsequenceRepository,
  DrizzleRelationshipStateRepository,
  DrizzleNarrativeThreadRepository,
  NarrativeConsequence,
  NarrativeThread,
  RelationshipState
} from '@storywarden/narrative/testing';
import { DrizzleTurnRepository, DrizzleEventLogRepository } from '@storywarden/audit/testing';
import { listCheckpointLabels } from '@storywarden/campaigns';
import { gmSessionPaths } from './gm/paths';
import { parseGmInput, type ParsedContextPacket } from '../../testing/gm-input';
import { createScriptedAgentRuntime, drizzleDatabaseOn } from '@storywarden/core/testing';
import { cleanupTempDirs, createTempDir } from '../../testing/live-session-fixture';
import { testAppPaths } from '../../testing/app-paths';

afterEach(cleanupTempDirs);

/** The checkpoint labels the GM context of a session is built from (never rendered into the input). */
function readCheckpointLabels(dataDir: string, sessionId: string) {
  const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
  runMigrations(db);

  try {
    return listCheckpointLabels(
      new DrizzleEventLogRepository(drizzleDatabaseOn(db)),
      sessionId,
      20
    );
  } finally {
    db.close();
  }
}

function readSessionStatus(dataDir: string, sessionId: string) {
  const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
  runMigrations(db);

  try {
    return new DrizzleSessionRepository(drizzleDatabaseOn(db)).get(sessionId)?.status;
  } finally {
    db.close();
  }
}

function readLatestTurn(dataDir: string, sessionId: string) {
  const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
  runMigrations(db);

  try {
    return new DrizzleTurnRepository(drizzleDatabaseOn(db)).getLatestForSession(sessionId);
  } finally {
    db.close();
  }
}

describe('createLiveSession', () => {
  it('exposes the campaign and session it plays', async () => {
    const dataDir = await createTempDir();
    const session = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      { ...testAppPaths, agentRuntime: createScriptedAgentRuntime().runtime }
    );

    expect(session.campaign).toEqual({
      id: 'default-campaign',
      name: 'Local Campaign',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0',
      playMode: 'solo'
    });
    expect(session.session).toEqual({
      id: 'default-campaign-session',
      title: 'Current Session'
    });
  });

  it('emits a GM-first session opening without creating a normal turn', async () => {
    const dataDir = await createTempDir();
    const session = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        ...testAppPaths,
        agentRuntime: createScriptedAgentRuntime({
          respond: ({ input }) => {
            const gmInput = parseGmInput(input);

            return `Lifecycle: ${gmInput.lifecycleKind ?? 'none'}/${gmInput.openingKind ?? 'none'}`;
          }
        }).runtime
      }
    );

    const result = await session.runOpening('resume');

    expect(result).toEqual({ text: 'Lifecycle: session_opening/resume' });
    expect(session.listEvents(20)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'session_opening_started',
          payload: expect.objectContaining({ openingKind: 'resume' })
        }),
        expect.objectContaining({
          kind: 'session_briefing_generated',
          payload: expect.objectContaining({
            openingKind: 'resume',
            text: 'Lifecycle: session_opening/resume'
          })
        }),
        expect.objectContaining({
          kind: 'session_opening_completed',
          payload: expect.objectContaining({
            openingKind: 'resume',
            text: 'Lifecycle: session_opening/resume'
          })
        })
      ])
    );
    expect(session.listEvents(20).map((event) => event.kind)).not.toEqual(
      expect.arrayContaining(['player_input', 'gm_response'])
    );
  });

  it('runs session openings on the GM agent session without turn metadata', async () => {
    const dataDir = await createTempDir();
    const scripted = createScriptedAgentRuntime();
    const session = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      { ...testAppPaths, agentRuntime: scripted.runtime }
    );
    const { turnContextFile } = gmSessionPaths(dataDir, session.campaign.id, session.session.id);
    const turnContexts: string[] = [];
    scripted.queueRuns(async () => {
      turnContexts.push(await fs.readFile(turnContextFile, 'utf8'));
      return 'Opening briefing.';
    });

    await expect(session.runOpening('resume')).resolves.toEqual({ text: 'Opening briefing.' });
    expect(scripted.sessions).toHaveLength(1);
    expect(scripted.inputs.map((input) => parseGmInput(input))).toEqual([
      expect.objectContaining({
        kind: 'lifecycle',
        lifecycleKind: 'session_opening',
        openingKind: 'resume'
      })
    ]);
    expect(turnContexts).toEqual(['{}']);
    expect(
      session
        .listEvents(20)
        .filter((event) => event.kind.startsWith('session_'))
        .map((event) => ({ kind: event.kind, turnId: event.turnId }))
    ).toEqual([
      { kind: 'session_opening_started', turnId: null },
      { kind: 'session_briefing_generated', turnId: null },
      { kind: 'session_opening_completed', turnId: null }
    ]);
  });

  it('ends the session with a wrap-up: lifecycle events, no normal turn, and a closed session row', async () => {
    const dataDir = await createTempDir();
    const scripted = createScriptedAgentRuntime();
    const session = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      { ...testAppPaths, agentRuntime: scripted.runtime }
    );
    scripted.queueRuns({
      inputIncludes: ['Lifecycle kind: session_wrap_up'],
      reply: 'Wrap-up complete.'
    });

    expect(readSessionStatus(dataDir, session.session.id)).toBe('open');

    const result = await session.end();

    expect(result).toEqual({ kind: 'wrapped_up', wrapUp: { text: 'Wrap-up complete.' } });
    expect(session.listEvents(20)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'session_wrap_up_started' }),
        expect.objectContaining({
          kind: 'session_wrap_up_completed',
          payload: { text: 'Wrap-up complete.' }
        })
      ])
    );
    expect(session.listEvents(20).map((event) => event.kind)).not.toEqual(
      expect.arrayContaining(['player_input', 'gm_response'])
    );
    expect(readSessionStatus(dataDir, session.session.id)).toBe('closed');
  });

  it('ends a session once: a second end narrates and writes nothing, and resolves with the first result', async () => {
    const dataDir = await createTempDir();
    const scripted = createScriptedAgentRuntime();
    const session = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      { ...testAppPaths, agentRuntime: scripted.runtime }
    );
    scripted.queueRuns({
      inputIncludes: ['Lifecycle kind: session_wrap_up'],
      reply: 'Wrap-up complete.'
    });

    const first = await session.end();
    const eventsAfterFirst = session.listEvents(50);
    const narrationsAfterFirst = scripted.inputs.length;
    const second = await session.end();

    expect(second).toEqual(first);
    expect(scripted.inputs).toHaveLength(narrationsAfterFirst);
    expect(session.listEvents(50)).toEqual(eventsAfterFirst);
    expect(readSessionStatus(dataDir, session.session.id)).toBe('closed');
  });

  it('shares one ending between two calls of end that overlap', async () => {
    const dataDir = await createTempDir();
    const scripted = createScriptedAgentRuntime();
    const session = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      { ...testAppPaths, agentRuntime: scripted.runtime }
    );
    scripted.queueRuns({
      inputIncludes: ['Lifecycle kind: session_wrap_up'],
      reply: 'Wrap-up complete.'
    });

    const [first, second] = await Promise.all([session.end(), session.end()]);

    expect(second).toEqual(first);
    expect(
      session.listEvents(50).filter((event) => event.kind === 'session_wrap_up_started')
    ).toHaveLength(1);
  });

  it('ends a session once across handles: a handle on a session another one ended narrates and writes nothing', async () => {
    const dataDir = await createTempDir();
    const env = { OPENAI_API_KEY: 'test-key', CODEX_DM_DATA_DIR: dataDir };
    const first = createScriptedAgentRuntime();
    const second = createScriptedAgentRuntime();
    const ending = await createLiveSession(env, { ...testAppPaths, agentRuntime: first.runtime });
    const other = await createLiveSession(env, { ...testAppPaths, agentRuntime: second.runtime });
    first.queueRuns({
      inputIncludes: ['Lifecycle kind: session_wrap_up'],
      reply: 'Wrap-up complete.'
    });

    await ending.end();
    const eventsAfterFirst = other.listEvents(50);

    await expect(other.end()).resolves.toEqual({ kind: 'already_ended' });
    expect(second.inputs).toEqual([]);
    expect(other.listEvents(50)).toEqual(eventsAfterFirst);
    expect(readSessionStatus(dataDir, other.session.id)).toBe('closed');
  });

  it('closes the session row and returns wrap_up_failed when the wrap-up narration throws', async () => {
    const dataDir = await createTempDir();
    const scripted = createScriptedAgentRuntime();
    const session = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      { ...testAppPaths, agentRuntime: scripted.runtime }
    );
    scripted.queueRuns(() => {
      throw new Error('wrap-up failed');
    });

    await expect(session.end()).resolves.toEqual({
      kind: 'wrap_up_failed',
      message: 'wrap-up failed'
    });
    expect(session.listEvents(20)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'session_wrap_up_started' }),
        expect.objectContaining({
          kind: 'session_wrap_up_failed',
          payload: { message: 'wrap-up failed' }
        })
      ])
    );
    expect(readSessionStatus(dataDir, session.session.id)).toBe('closed');
  });

  it('persists event log, recap, and checkpoints across restarts', async () => {
    const dataDir = await createTempDir();
    const packets: ParsedContextPacket[] = [];
    const scripted = createScriptedAgentRuntime({
      respond: ({ input }) => {
        const gmInput = parseGmInput(input);
        packets.push(gmInput.packet);

        return gmInput.request === 'Continue deeper.'
          ? 'Continued'
          : `Narrated: ${gmInput.request}`;
      }
    });
    const firstSession = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      { ...testAppPaths, agentRuntime: scripted.runtime }
    );
    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    const campaigns = new DrizzleCampaignRepository(drizzleDatabaseOn(db));

    expect(campaigns.get('default-campaign')).toEqual(
      expect.objectContaining({
        systemModuleId: 'example-fantasy',
        systemModuleVersion: '0.2.0',
        locale: 'en',
        activePolicyVersion: 1
      })
    );

    const firstTurn = await firstSession.runGmTurn('Enter the flooded ruins.');
    const checkpoint = await firstSession.saveCheckpoint('before-door');

    expect(firstTurn).toEqual({ text: 'Narrated: Enter the flooded ruins.' });
    expect(packets.at(0)?.recap).toBe('');
    expect(packets.at(0)?.recentDialogue).toEqual(['Player: Enter the flooded ruins.']);
    expect(checkpoint).toEqual({
      id: expect.any(String),
      label: 'before-door'
    });
    expect(
      firstSession.listEvents(10).filter((event) => event.kind === 'checkpoint_saved')
    ).toEqual([
      expect.objectContaining({
        payload: { checkpointId: checkpoint.id, label: 'before-door' }
      })
    ]);
    await expect(fs.stat(path.join(dataDir, 'codex-dm.sqlite'))).resolves.toBeDefined();

    const restartedSession = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      { ...testAppPaths, agentRuntime: scripted.runtime }
    );

    const secondTurn = await restartedSession.runGmTurn('Continue deeper.');

    expect(secondTurn).toEqual({ text: 'Continued' });
    expect(packets).toHaveLength(2);
    expect(packets.at(1)?.recap).toContain('Player: Enter the flooded ruins.');
    expect(packets.at(1)?.recentDialogue).toEqual([
      'Player: Enter the flooded ruins.',
      'GM: Narrated: Enter the flooded ruins.',
      'Player: Continue deeper.'
    ]);
    expect(readCheckpointLabels(dataDir, restartedSession.session.id)).toContain('before-door');
    expect(restartedSession.listEvents(10).map((event) => event.kind)).toEqual(
      expect.arrayContaining(['player_input', 'gm_response', 'checkpoint_saved'])
    );
    await expect(
      fs.readFile(
        path.join(dataDir, 'campaigns', 'default-campaign', 'policy', 'policy.v1.yaml'),
        'utf8'
      )
    ).resolves.toEqual(expect.stringContaining('schemaVersion: 1'));
    await expect(
      fs.readFile(
        path.join(dataDir, 'campaigns', 'default-campaign', 'policy', 'policy.v1.yaml'),
        'utf8'
      )
    ).resolves.toEqual(expect.stringContaining('engine:\n  locale: en'));
    await expect(
      fs.readFile(
        path.join(dataDir, 'campaigns', 'default-campaign', 'policy', 'policy.v1.yaml'),
        'utf8'
      )
    ).resolves.toEqual(expect.stringContaining('judgment:\n  rollDisposition: standard'));
    await expect(
      fs.readFile(
        path.join(dataDir, 'campaigns', 'default-campaign', 'policy', 'policy.v1.yaml'),
        'utf8'
      )
    ).resolves.toEqual(expect.stringContaining('tone:\n  narrationDensity: balanced'));
  });

  it('restores persisted scene state into the next GM context packet', async () => {
    const dataDir = await createTempDir();
    const campaignId = 'default-campaign';
    const firstSession = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        ...testAppPaths,
        agentRuntime: createScriptedAgentRuntime({
          respond: async ({ input, callTool }) => {
            await callTool('update_scene_state', {
              locationId: 'flooded-ruins',
              title: 'Flooded Ruins',
              summary: `Scene updated after: ${parseGmInput(input).request}`,
              activeNpcIds: ['keeper'],
              openThreads: ['open the sealed door'],
              round: 1
            });
            return 'Scene updated';
          }
        }).runtime
      }
    );

    await firstSession.runGmTurn('Set the opening scene.');

    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    const drizzle = drizzleDatabaseOn(db);
    const characters = new DrizzleCharacterRepository(drizzle);
    const relationships = new DrizzleRelationshipStateRepository(drizzle);
    const consequences = new DrizzleNarrativeConsequenceRepository(drizzle);
    const threads = new DrizzleNarrativeThreadRepository(drizzle);

    characters.upsert({
      id: 'pc_1',
      campaignId,
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0',
      kind: 'player',
      sheetVersion: 1,
      moduleSheet: {},
      derivedCache: {
        displayName: 'Nim',
        summary: ['Scout']
      }
    });

    relationships.add(
      RelationshipState.restore({
        id: 'rel-1',
        campaignId,
        kind: 'trust',
        sourceRefKind: 'character',
        sourceRefId: 'pc_1',
        targetRefKind: 'npc',
        targetRefId: 'keeper',
        summary: 'The keeper trusts Nim.',
        visibility: 'public',
        promotion: 'gm_context',
        status: 'active',
        strengthValue: 2,
        rankKey: null
      })
    );

    consequences.add(
      NarrativeConsequence.restore({
        id: 'con-1',
        campaignId,
        kind: 'campaign_clock',
        subjectRefKind: 'campaign',
        subjectRefId: campaignId,
        targetRefKind: 'campaign',
        targetRefId: campaignId,
        scope: 'campaign',
        summary: 'The floodwaters keep rising.',
        detailJson: JSON.stringify({ clock: 2 }),
        visibility: 'owner_audit',
        promotion: 'mechanical_candidate',
        status: 'active'
      })
    );

    threads.add(
      NarrativeThread.restore({
        id: 'thread-1',
        campaignId,
        kind: 'mystery',
        title: 'Who sealed the door?',
        subjectRefKind: 'location',
        subjectRefId: 'flooded-ruins',
        targetRefKind: 'npc',
        targetRefId: 'keeper',
        summary: 'The sealed door matters to the keeper.',
        visibility: 'public',
        promotion: 'none',
        status: 'open'
      })
    );

    const packets: ParsedContextPacket[] = [];
    const restartedSession = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        ...testAppPaths,
        agentRuntime: createScriptedAgentRuntime({
          respond: ({ input }) => {
            packets.push(parseGmInput(input).packet);
            return 'Loaded persisted scene';
          }
        }).runtime
      }
    );

    const turn = await restartedSession.runGmTurn('What do I see?');

    expect(turn).toEqual({ text: 'Loaded persisted scene' });
    expect(packets).toHaveLength(1);

    const packet = packets[0];

    expect(packet.scene).toEqual({
      locationId: 'flooded-ruins',
      title: 'Flooded Ruins',
      summary: 'Scene updated after: Set the opening scene.',
      activeNpcIds: ['keeper'],
      openThreads: ['open the sealed door'],
      round: 1
    });
    expect(packet.narrative.relationships).toEqual([
      expect.objectContaining({
        id: 'rel-1',
        sourceRefId: 'pc_1',
        targetRefId: 'keeper'
      })
    ]);
    expect(packet.narrative.consequences).toEqual([
      expect.objectContaining({
        id: 'con-1',
        promotion: 'mechanical_candidate'
      })
    ]);
    expect(packet.narrative.threads).toEqual([
      expect.objectContaining({
        id: 'thread-1',
        title: 'Who sealed the door?'
      })
    ]);
    expect(packet.narrative.promotedContext).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          stateId: 'rel-1',
          promotion: 'gm_context'
        }),
        expect.objectContaining({
          stateId: 'con-1',
          promotion: 'mechanical_candidate'
        })
      ])
    );
  });

  it('retains player input linkage when a recorded turn fails', async () => {
    const dataDir = await createTempDir();
    const session = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        ...testAppPaths,
        agentRuntime: createScriptedAgentRuntime({
          respond: () => {
            throw new Error('Narration failed');
          }
        }).runtime
      }
    );

    await expect(session.runGmTurn('Trigger a failure.')).rejects.toThrow('Narration failed');

    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    const turns = new DrizzleTurnRepository(drizzleDatabaseOn(db));
    const latestTurn = turns.getLatestForSession(session.session.id);

    if (!latestTurn) {
      throw new Error('Expected a recorded turn');
    }

    expect(latestTurn).toEqual(
      expect.objectContaining({
        status: 'failed',
        playerInputEventId: expect.any(Number),
        gmResponseEventId: null
      })
    );
  });

  it('fails a turn and marks it failed when Codex replies with nothing', async () => {
    const dataDir = await createTempDir();
    const env = { OPENAI_API_KEY: 'test-key', CODEX_DM_DATA_DIR: dataDir };
    const codexInputs: string[] = [];
    const session = await createLiveSession(env, {
      ...testAppPaths,
      // The real Codex adapter; only the Codex SDK client is a stand-in, whose thread answers
      // every run with an empty final response.
      agentRuntime: new CodexRuntime(loadConfig(env).ai, () => ({
        startThread: () => ({
          run: (input) => {
            codexInputs.push(input);

            return Promise.resolve({ finalResponse: '' });
          }
        })
      }))
    });

    await expect(session.runGmTurn('Scout the bridge.')).rejects.toThrow(
      'GM run completed without a text response'
    );
    expect(codexInputs.map((input) => parseGmInput(input).request)).toEqual(['Scout the bridge.']);
    expect(readLatestTurn(dataDir, session.session.id)).toEqual(
      expect.objectContaining({
        status: 'failed',
        playerInputEventId: expect.any(Number),
        gmResponseEventId: null
      })
    );
    expect(session.listEvents(20).map((event) => event.kind)).not.toContain('gm_response');
  });

  it('isolates scene context and checkpoint labels across campaigns in the same data directory', async () => {
    const dataDir = await createTempDir();
    const firstSession = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        ...testAppPaths,
        campaignId: 'campaign-a',
        agentRuntime: createScriptedAgentRuntime({
          respond: async ({ input, callTool }) => {
            await callTool('update_scene_state', {
              locationId: 'campaign-a-ruins',
              title: 'Campaign A Ruins',
              summary: `Scene from ${parseGmInput(input).request}`,
              activeNpcIds: ['npc-a'],
              openThreads: ['recover the relic'],
              round: 2
            });
            return 'A response';
          }
        }).runtime
      }
    );

    await firstSession.runGmTurn('Begin campaign A.');
    await firstSession.saveCheckpoint('alpha');

    const packets: ParsedContextPacket[] = [];
    const secondSession = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        ...testAppPaths,
        campaignId: 'campaign-b',
        agentRuntime: createScriptedAgentRuntime({
          respond: ({ input }) => {
            packets.push(parseGmInput(input).packet);
            return 'B response';
          }
        }).runtime
      }
    );

    await expect(secondSession.runGmTurn('Begin campaign B.')).resolves.toEqual({
      text: 'B response'
    });
    expect(packets).toHaveLength(1);
    expect(packets[0].recap).toBe('');
    expect(packets[0].scene).toEqual({
      locationId: 'camp',
      title: 'At Camp',
      summary: 'The party regroups while the next scene takes shape.',
      activeNpcIds: [],
      openThreads: [],
      round: 0
    });
    expect(readCheckpointLabels(dataDir, firstSession.session.id)).toContain('alpha');
    expect(readCheckpointLabels(dataDir, secondSession.session.id)).not.toContain('alpha');
  });

  it('runs a turn with an in-process tool call that carries the turn id', async () => {
    const dataDir = await createTempDir();
    const scripted = createScriptedAgentRuntime();
    const session = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      { ...testAppPaths, agentRuntime: scripted.runtime }
    );
    scripted.queueRuns({
      toolCalls: [
        {
          name: 'register_narrative_ref',
          arguments: { refKind: 'npc', refId: 'seer', displayName: 'The Seer' }
        }
      ],
      reply: 'The seer looks up from the embers.'
    });

    await session.runGmTurn('I greet the seer.');

    const events = session.listEvents();
    const playerInput = events.find((event) => event.kind === 'player_input');
    const registered = events.find((event) => event.kind === 'narrative_ref_registered');

    expect(playerInput?.turnId).toEqual(expect.any(String));
    expect(registered?.turnId).toBe(playerInput?.turnId);
    expect(registered?.policyVersionId).toBe(playerInput?.policyVersionId);
  });

  it('narrates through the injected agent runtime', async () => {
    const dataDir = await createTempDir();
    const scripted = createScriptedAgentRuntime();
    const session = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      { ...testAppPaths, agentRuntime: scripted.runtime }
    );
    scripted.queueRuns({ reply: 'Agent runtime response' });

    const result = await session.runGmTurn('Scout the bridge.');

    expect(result).toEqual({ text: 'Agent runtime response' });
    const gmInput = parseGmInput(defined(scripted.inputs[0], 'the turn input'));

    expect(gmInput.request).toBe('Scout the bridge.');
    expect(gmInput.packet.recentDialogue).toEqual(['Player: Scout the bridge.']);
    expect(scripted.sessions).toHaveLength(1);
    expect(session.model).toBe('scripted-model');
  });
});
