import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, it, vi } from 'vitest';
import { expect } from '../../support/expect.js';
import { createLiveSession } from '#use-cases/bootstrap.js';
import { createDatabase, runMigrations } from '#infra/db/database.js';
import { createCampaignRepository } from '#domains/campaign/campaign-repository.js';
import { createCharacterRepository } from '#domains/actors/characters/character-repository.js';
import { createNarrativeConsequenceRepository } from '#domains/narrative/narrative-consequence-repository.js';
import { createRelationshipStateRepository } from '#domains/narrative/relationship-state-repository.js';
import { createNarrativeThreadRepository } from '#domains/narrative/narrative-thread-repository.js';
import { createTurnRepository } from '#domains/audit/turn-repository.js';
import { createSessionRepository } from '#domains/campaign/sessions/session-repository.js';
import type { GmRunContext } from '#gm/types.js';
import { promiseTry } from '#shared/promise-try.js';
import { cleanupTempDirs, createTempDir } from './support.js';

afterEach(cleanupTempDirs);

function readSessionStatus(dataDir: string, sessionId: string) {
  const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
  runMigrations(db);

  try {
    return createSessionRepository(db).get(sessionId)?.status;
  } finally {
    db.close();
  }
}

describe('createLiveSession', () => {
  it('exposes the campaign and session it plays', async () => {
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
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: () => Promise.resolve('unused'),
        runLifecycleNarration: (_input, context) =>
          promiseTry(() => `Lifecycle: ${context.lifecycleKind}/${context.openingKind ?? 'none'}`)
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

  it('adapts session openings through runNarration when no lifecycle override is provided', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: (_input, context) => promiseTry(() => `turn=${context.turnId.length}`)
      }
    );

    await expect(session.runOpening('resume')).resolves.toEqual({
      text: expect.stringMatching(/^turn=\d+$/)
    });
  });

  it('ends the session with a wrap-up: lifecycle events, no normal turn, and a closed session row', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: () => Promise.resolve('unused'),
        runLifecycleNarration: () => Promise.resolve('Wrap-up complete.')
      }
    );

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

  it('closes the session row and returns wrap_up_failed when the wrap-up narration throws', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: () => Promise.resolve('unused'),
        runLifecycleNarration: () =>
          promiseTry(() => {
            throw new Error('wrap-up failed');
          })
      }
    );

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
    const firstSession = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: (input, context) =>
          promiseTry(() => {
            expect(context.contextPacket.recap).toBe('');
            expect(context.contextPacket.recentDialogue).toEqual([
              'Player: Enter the flooded ruins.'
            ]);
            return `Narrated: ${input}`;
          })
      }
    );
    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    const campaigns = createCampaignRepository(db);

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

    const restartedSession = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: (_input, context) =>
          promiseTry(() => {
            expect(context.contextPacket.recap).toContain('Player: Enter the flooded ruins.');
            expect(context.contextPacket.recentDialogue).toEqual([
              'Player: Enter the flooded ruins.',
              'GM: Narrated: Enter the flooded ruins.',
              'Player: Continue deeper.'
            ]);
            expect(context.checkpointLabels).toContain('before-door');
            return 'Continued';
          })
      }
    );

    const secondTurn = await restartedSession.runGmTurn('Continue deeper.');

    expect(secondTurn).toEqual({ text: 'Continued' });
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
    const firstSession = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: async (input, _context, helpers) => {
          await helpers.registry.execute('update_scene_state', {
            locationId: 'flooded-ruins',
            title: 'Flooded Ruins',
            summary: `Scene updated after: ${input}`,
            activeNpcIds: ['keeper'],
            openThreads: ['open the sealed door'],
            round: 1
          });
          return 'Scene updated';
        }
      }
    );

    await firstSession.runGmTurn('Set the opening scene.');

    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    const characters = createCharacterRepository(db);
    const relationships = createRelationshipStateRepository(db);
    const consequences = createNarrativeConsequenceRepository(db);
    const threads = createNarrativeThreadRepository(db);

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

    relationships.upsert({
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
    });

    consequences.create({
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
    });

    threads.create({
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
    });

    const restartedSession = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: (_input, context) =>
          promiseTry(() => {
            expect(context.contextPacket.scene).toEqual({
              locationId: 'flooded-ruins',
              title: 'Flooded Ruins',
              summary: 'Scene updated after: Set the opening scene.',
              activeNpcIds: ['keeper'],
              openThreads: ['open the sealed door'],
              round: 1
            });
            expect(context.contextPacket.narrative.relationships).toEqual([
              expect.objectContaining({
                id: 'rel-1',
                sourceRefId: 'pc_1',
                targetRefId: 'keeper'
              })
            ]);
            expect(context.contextPacket.narrative.consequences).toEqual([
              expect.objectContaining({
                id: 'con-1',
                promotion: 'mechanical_candidate'
              })
            ]);
            expect(context.contextPacket.narrative.threads).toEqual([
              expect.objectContaining({
                id: 'thread-1',
                title: 'Who sealed the door?'
              })
            ]);
            expect(context.contextPacket.narrative.promotedContext).toEqual(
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
            return 'Loaded persisted scene';
          })
      }
    );

    const turn = await restartedSession.runGmTurn('What do I see?');

    expect(turn).toEqual({ text: 'Loaded persisted scene' });
  });

  it('retains player input linkage when a recorded turn fails', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: () =>
          promiseTry(() => {
            throw new Error('Narration failed');
          })
      }
    );

    await expect(session.runGmTurn('Trigger a failure.')).rejects.toThrow('Narration failed');

    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    const turns = createTurnRepository(db);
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

  it('isolates scene context and checkpoint labels across campaigns in the same data directory', async () => {
    const dataDir = await createTempDir();
    const firstSession = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        campaignId: 'campaign-a',
        generateDraft: ({ theme, playMode }) =>
          promiseTry(() => ({
            slug: 'unused-a',
            title: `${theme}-${playMode}`,
            synopsis: 'unused'
          })),
        runNarration: async (input, _context, helpers) => {
          await helpers.registry.execute('update_scene_state', {
            locationId: 'campaign-a-ruins',
            title: 'Campaign A Ruins',
            summary: `Scene from ${input}`,
            activeNpcIds: ['npc-a'],
            openThreads: ['recover the relic'],
            round: 2
          });
          return 'A response';
        }
      }
    );

    await firstSession.runGmTurn('Begin campaign A.');
    await firstSession.saveCheckpoint('alpha');

    const secondSession = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        campaignId: 'campaign-b',
        generateDraft: ({ theme, playMode }) =>
          promiseTry(() => ({
            slug: 'unused-b',
            title: `${theme}-${playMode}`,
            synopsis: 'unused'
          })),
        runNarration: (_input, context) =>
          promiseTry(() => {
            expect(context.contextPacket.recap).toBe('');
            expect(context.contextPacket.scene).toEqual({
              locationId: 'camp',
              title: 'At Camp',
              summary: 'The party regroups while the next scene takes shape.',
              activeNpcIds: [],
              openThreads: [],
              round: 0
            });
            expect(context.checkpointLabels).not.toContain('alpha');
            return 'B response';
          })
      }
    );

    await secondSession.runGmTurn('Begin campaign B.');
  });

  it('uses the injected GM runtime when narration is not overridden directly', async () => {
    const dataDir = await createTempDir();
    const runTurn = vi.fn((_input: string, context: GmRunContext) =>
      promiseTry(() => {
        expect(context.contextPacket.recentDialogue).toEqual(['Player: Scout the bridge.']);
        return 'Codex runtime response';
      })
    );
    const runLifecycle = vi.fn(() => Promise.resolve('Lifecycle runtime response'));
    const createGmRuntime = vi.fn(() => ({ runTurn, runLifecycle }));
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        createGmRuntime
      }
    );

    const result = await session.runGmTurn('Scout the bridge.');

    expect(result).toEqual({ text: 'Codex runtime response' });
    expect(createGmRuntime).toHaveBeenCalledTimes(1);
  });
});
