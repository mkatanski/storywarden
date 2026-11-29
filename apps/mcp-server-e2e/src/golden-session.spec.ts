import { afterEach, describe, it } from 'vitest';
import { defined, expect } from '@storywarden/shared/testing';
import {
  createCampaignDataDir,
  FIGHTER_TEMPLATE_ID,
  importCharacter,
  readOwnerAudit,
  releaseStdioResources,
  STDIO_CAMPAIGN_ID,
  STDIO_SESSION_ID,
  stdioServerLaunch
} from './support/mcp-stdio';
import { createScriptedStdioGm, type ScriptedGmRun } from './support/scripted-stdio-gm';
import { createLiveSession, testAppPaths } from '@storywarden/play/testing';

/**
 * A short solo session played end to end. Only the model is scripted: it replays the GM's tool calls
 * and replies. Everything else is production code. The live session builds each GM input and runs
 * the opening and the turn, and every GM run launches the built MCP server as a child process and
 * opens the campaign's session on its connection and calls its tools over stdio against a
 * temporary SQLite database. The server runs them as an external GM, outside the live session's
 * turn, which lives in another process: each run's mechanics go into an implicit turn of the
 * server's own, which their events carry.
 */

afterEach(releaseStdioResources);

const OPENING_REPLY =
  'Knee-deep water fills the collapsed temple. Ahead, a cracked door leans in its frame.';
const LISTEN_REPLY = 'You slip on the stones, but through the crack you hear something breathing.';

function buildScript(characterId: string): ScriptedGmRun[] {
  return [
    {
      inputIncludes: ['Open the next session of the campaign', 'Rowan Ironvale'],
      toolCalls: [
        {
          name: 'update_scene_state',
          arguments: {
            locationId: 'flooded-ruins',
            title: 'The Flooded Ruins',
            summary: 'Knee-deep water fills a collapsed temple.',
            openThreads: ['the cracked door']
          }
        }
      ],
      reply: OPENING_REPLY
    },
    {
      // The scene title proves the live session reads back what the MCP server process wrote.
      inputIncludes: ['I wade to the cracked door and listen.', '"title": "The Flooded Ruins"'],
      toolCalls: [
        {
          name: 'resolve_check',
          arguments: {
            profileId: 'ability_check',
            actorSubject: { kind: 'character', id: characterId },
            actor: { source: 'hidden_roll', seed: 7 },
            target: { kind: 'dc', value: 12, visibility: 'public' }
          }
        },
        {
          name: 'spend_resource',
          arguments: {
            characterId,
            resourceId: 'hit_points',
            amount: 2,
            reasonCode: 'slipped_on_wet_stones'
          }
        }
      ],
      reply: LISTEN_REPLY
    }
  ];
}

async function startGoldenSession() {
  const dataDir = await createCampaignDataDir('Flooded ruins');
  const gm = createScriptedStdioGm(stdioServerLaunch(dataDir));
  const session = await createLiveSession(
    { CODEX_DM_DATA_DIR: dataDir },
    {
      ...testAppPaths,
      campaignId: STDIO_CAMPAIGN_ID,
      sessionId: STDIO_SESSION_ID,
      dataDir,
      agentRuntime: gm.runtime
    }
  );

  return { session, gm };
}

describe('golden session', () => {
  it('plays a session through the real live session and MCP server', async () => {
    const { session, gm } = await startGoldenSession();
    const characterId = await importCharacter(session, FIGHTER_TEMPLATE_ID);

    gm.queueRuns(...buildScript(characterId));

    await expect(session.runOpening('new_session')).resolves.toEqual({ text: OPENING_REPLY });
    await expect(session.runGmTurn('I wade to the cracked door and listen.')).resolves.toEqual({
      text: LISTEN_REPLY
    });
    await expect(session.searchRules('initiative')).resolves.toEqual({ title: 'Encounter Flow' });
    await expect(session.saveCheckpoint('before-door')).resolves.toEqual({
      id: expect.any(String),
      label: 'before-door'
    });
    expect(gm.remainingRuns()).toBe(0);

    const events = session.listEvents(100);
    const playerInput = events.find((event) => event.kind === 'player_input');
    const hiddenCheck = defined(
      gm.toolCalls.find((call) => call.name === 'resolve_check'),
      'the scripted resolve_check call'
    );

    // The live session writes the player's input and the GM's response in the turn it began.
    expect(playerInput?.turnId).toEqual(expect.any(String));
    expect(events.find((event) => event.kind === 'gm_response')).toMatchObject({
      turnId: playerInput?.turnId,
      payload: { text: LISTEN_REPLY }
    });
    // The server writes the mechanics the GM's tool calls made.
    expect(events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'resolution_resolved', visibility: 'gm_hidden' }),
        expect.objectContaining({
          kind: 'resource_state_changed',
          visibility: 'public',
          payload: expect.objectContaining({
            subject: { kind: 'character', id: characterId },
            changeKind: 'spent'
          })
        })
      ])
    );
    expect(events.map((event) => event.kind)).toEqual([
      'character_imported',
      'character_state_reconciled',
      'session_opening_started',
      'implicit_turn_opened',
      'scene_updated',
      'session_briefing_generated',
      'session_opening_completed',
      'player_input',
      'implicit_turn_opened',
      'resolution_resolved',
      'resource_state_changed',
      'gm_response',
      'rules_lookup',
      'checkpoint_saved'
    ]);
    // The turn's mechanics share the implicit turn the server opened for the check.
    const serverTurnIds = events
      .filter((event) => ['resolution_resolved', 'resource_state_changed'].includes(event.kind))
      .map((event) => event.turnId);
    expect(serverTurnIds).toEqual([expect.any(String), serverTurnIds[0]]);
    expect(serverTurnIds[0]).not.toBe(playerInput?.turnId);

    // Hidden mechanics written by the server show up in the audit, with where the server opened its
    // implicit turns; public ones stay out of it.
    await expect(readOwnerAudit(session)).resolves.toEqual([
      { kind: 'resolution_resolved', payload: hiddenCheck.result, visibility: 'gm_hidden' },
      {
        kind: 'implicit_turn_opened',
        payload: { tool: 'resolve_check' },
        visibility: 'owner_audit'
      },
      {
        kind: 'implicit_turn_opened',
        payload: { tool: 'update_scene_state' },
        visibility: 'owner_audit'
      }
    ]);
  });
});
