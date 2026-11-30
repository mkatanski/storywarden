import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { afterEach, describe, it } from 'vitest';
import { z } from 'zod';
import { defined, expect } from '@storywarden/shared/testing';
import {
  createScriptedAgentRuntime,
  createLiveSession,
  testAppPaths
} from '@storywarden/play/testing';
import {
  callTool,
  connectMcpClient,
  createTempDir,
  FIGHTER_TEMPLATE_ID,
  readOwnerAudit,
  releaseStdioResources,
  stdioServerLaunch
} from './support/mcp-stdio';

/**
 * A campaign begun from an MCP client and continued in the TUI, on one data directory. Only the
 * models are scripted. First an MCP client drives the built server over stdio, as the client's
 * model would: it creates a campaign, imports a character, opens the session and runs the scene,
 * a hidden check, a spend and a checkpoint, which the server writes in an implicit turn. The
 * server stops, and the TUI's live session opens the same session: it closes the turn the stopped
 * server left in progress, and its GM narrates the opening and a turn from the state the server
 * wrote. Turns, the opening and the wrap-up over MCP come with SW-125.
 */

afterEach(releaseStdioResources);

const OPENING_REPLY =
  'Knee-deep water fills the collapsed temple. Ahead, a cracked door leans in its frame.';
const LISTEN_REPLY = 'You slip on the stones, but through the crack you hear something breathing.';

const createdCampaign = z.object({ campaign: z.object({ id: z.string() }) });
const importedCharacter = z.object({ characterId: z.string() });
const openedSession = z.object({ session: z.object({ id: z.string() }) });

/** The client's model sets up a campaign and plays its first mechanics; the ids it played. */
async function playOverMcp(client: Client) {
  const { campaign } = createdCampaign.parse(
    await callTool(client, 'create_campaign', {
      systemId: 'dnd5e-basic',
      systemVersion: '1.0.0',
      name: 'Flooded ruins',
      playMode: 'solo'
    })
  );
  const { characterId } = importedCharacter.parse(
    await callTool(client, 'import_character', { templateId: FIGHTER_TEMPLATE_ID })
  );
  const { session } = openedSession.parse(await callTool(client, 'open_session', {}));

  await callTool(client, 'update_scene_state', {
    locationId: 'flooded-ruins',
    title: 'The Flooded Ruins',
    summary: 'Knee-deep water fills a collapsed temple.',
    openThreads: ['the cracked door']
  });
  const hiddenCheck = await callTool(client, 'resolve_check', {
    profileId: 'ability_check',
    actorSubject: { kind: 'character', id: characterId },
    actor: { source: 'hidden_roll', seed: 7 },
    target: { kind: 'dc', value: 12, visibility: 'public' }
  });
  await callTool(client, 'spend_resource', {
    characterId,
    resourceId: 'hit_points',
    amount: 2,
    reasonCode: 'slipped_on_wet_stones'
  });
  await callTool(client, 'save_checkpoint', { label: 'at-the-door' });

  return { campaignId: campaign.id, characterId, sessionId: session.id, hiddenCheck };
}

describe('golden session', () => {
  it('plays a campaign from an MCP client on the built server, then continues its session in the TUI', async () => {
    const dataDir = await createTempDir('codex-dm-golden-');
    const client = await connectMcpClient(stdioServerLaunch(dataDir));
    const played = await playOverMcp(client);
    await client.close();

    const gm = createScriptedAgentRuntime();
    gm.queueRuns(
      {
        inputIncludes: ['Open the next session of the campaign', 'Rowan Ironvale'],
        reply: OPENING_REPLY
      },
      {
        // The scene title proves the live session reads back what the MCP server process wrote.
        inputIncludes: ['I wade to the cracked door and listen.', '"title": "The Flooded Ruins"'],
        reply: LISTEN_REPLY
      }
    );
    const session = await createLiveSession(
      { CODEX_DM_DATA_DIR: dataDir },
      {
        ...testAppPaths,
        campaignId: played.campaignId,
        sessionId: played.sessionId,
        dataDir,
        agentRuntime: gm.runtime
      }
    );

    await expect(session.runOpening('new_session')).resolves.toEqual({ text: OPENING_REPLY });
    await expect(session.runGmTurn('I wade to the cracked door and listen.')).resolves.toEqual({
      text: LISTEN_REPLY
    });
    await expect(session.searchRules('initiative')).resolves.toEqual({ title: 'Encounter Flow' });
    expect(gm.remainingRuns()).toBe(0);

    const events = session.listEvents(100);
    const serverTurnId = defined(events[0]?.turnId, 'the server turn');
    const playerInput = defined(events.find((event) => event.kind === 'player_input'));

    expect(events.map((event) => [event.kind, event.turnId])).toEqual([
      // The server ran every mechanic in the implicit turn its first write opened.
      ['implicit_turn_opened', serverTurnId],
      ['scene_updated', serverTurnId],
      ['resolution_resolved', serverTurnId],
      ['resource_state_changed', serverTurnId],
      ['checkpoint_saved', serverTurnId],
      // The TUI's open closed the turn the stopped server left in progress.
      ['turn_abandoned', serverTurnId],
      ['session_opening_started', null],
      ['session_briefing_generated', null],
      ['session_opening_completed', null],
      ['player_input', playerInput.turnId],
      ['gm_response', playerInput.turnId],
      ['rules_lookup', null]
    ]);
    expect(playerInput.turnId).not.toBe(serverTurnId);
    expect(events.find((event) => event.kind === 'resource_state_changed')).toMatchObject({
      visibility: 'public',
      payload: expect.objectContaining({
        subject: { kind: 'character', id: played.characterId },
        changeKind: 'spent'
      })
    });

    // The hidden check the server wrote shows up in the audit, with where the server opened its
    // implicit turn; public mechanics stay out of it.
    await expect(readOwnerAudit(session)).resolves.toEqual(
      expect.arrayContaining([
        {
          kind: 'resolution_resolved',
          turnId: serverTurnId,
          payload: played.hiddenCheck,
          visibility: 'gm_hidden'
        },
        {
          kind: 'implicit_turn_opened',
          turnId: serverTurnId,
          payload: { tool: 'update_scene_state' },
          visibility: 'owner_audit'
        }
      ])
    );
  });
});
