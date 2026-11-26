import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, it, vi } from 'vitest';
import { expect } from '../../support/expect.js';
import { createLiveSession } from '../../../src/app/bootstrap.js';
import { createDatabase, runMigrations } from '../../../src/db/database.js';
import { createCampaignRepository } from '../../../src/db/repositories/campaign-repository.js';
import { createCharacterRepository } from '../../../src/db/repositories/character-repository.js';
import { createNarrativeConsequenceRepository } from '../../../src/db/repositories/narrative-consequence-repository.js';
import { createRelationshipStateRepository } from '../../../src/db/repositories/relationship-state-repository.js';
import { createNarrativeThreadRepository } from '../../../src/db/repositories/narrative-thread-repository.js';
import { createTurnRepository } from '../../../src/db/repositories/turn-repository.js';
import type { GmRunContext } from '../../../src/gm/types.js';
import { promiseTry } from '../../../src/core/promise-try.js';
import { cleanupTempDirs, createTempDir } from './support.js';

afterEach(cleanupTempDirs);

describe('createLiveSession', () => {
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

    const result = await session.runSessionOpening('resume');

    expect(result.output).toBe('Lifecycle: session_opening/resume');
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

    await expect(session.runSessionOpening('resume')).resolves.toEqual({
      output: expect.stringMatching(/^turn=\d+$/)
    });
  });

  it('emits wrap-up lifecycle events and does not create a normal turn for wrap-up', async () => {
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

    const result = await session.runSessionWrapUp();

    expect(result.output).toBe('Wrap-up complete.');
    expect(session.listEvents(20)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'session_wrap_up_started' }),
        expect.objectContaining({ kind: 'session_wrap_up_completed' })
      ])
    );
    expect(session.listEvents(20).map((event) => event.kind)).not.toEqual(
      expect.arrayContaining(['player_input', 'gm_response'])
    );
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

    const firstTurn = await firstSession.handleInput('Enter the flooded ruins.');
    const checkpoint = await firstSession.handleInput('/checkpoint before-door');

    expect(firstTurn.output).toBe('Narrated: Enter the flooded ruins.');
    expect(checkpoint.output).toContain('Checkpoint saved');
    expect(checkpoint.checkpoint).toEqual({
      id: expect.any(String),
      label: 'before-door'
    });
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

    const secondTurn = await restartedSession.handleInput('Continue deeper.');

    expect(secondTurn.output).toBe('Continued');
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

    await firstSession.handleInput('Set the opening scene.');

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

    const turn = await restartedSession.handleInput('What do I see?');

    expect(turn.output).toBe('Loaded persisted scene');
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

    await expect(session.handleInput('Trigger a failure.')).rejects.toThrow('Narration failed');

    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    const turns = createTurnRepository(db);
    const latestTurn = turns.getLatestForSession(session.sessionId);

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

    await firstSession.handleInput('Begin campaign A.');
    await firstSession.handleInput('/checkpoint alpha');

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

    await secondSession.handleInput('Begin campaign B.');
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

    const result = await session.handleInput('Scout the bridge.');

    expect(result.output).toBe('Codex runtime response');
    expect(createGmRuntime).toHaveBeenCalledTimes(1);
  });
});
