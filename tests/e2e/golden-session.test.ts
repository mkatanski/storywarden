import { afterEach, describe, it } from 'vitest';
import { defined } from '../support/defined.js';
import { expect } from '../support/expect.js';
import {
  createCampaignDataDir,
  FIGHTER_TEMPLATE_ID,
  importCharacter,
  readOwnerAudit,
  releaseStdioResources,
  STDIO_CAMPAIGN_ID,
  stdioAdvancementDerivedStateLookup
} from '../support/mcp-stdio.js';
import { createScriptedCodexClient, type ScriptedGmRun } from '../support/scripted-codex.js';
import { createLiveSession } from '#use-cases/bootstrap.js';
import { createCodexGmRuntime } from '#gm/adapters/codex/codex-gm.js';

/**
 * A short solo session played end to end. Only the model is scripted: a stand-in for the Codex SDK
 * client replays the GM's tool calls and replies. Everything below it is production code. The live
 * session builds each GM prompt and turn context, `createCodexGmRuntime` writes the turn context
 * file and hands the stand-in its real MCP launch config, and every GM run launches the MCP server
 * from that config as a child process and calls its tools over stdio against a temporary SQLite
 * database, as `codex exec` does.
 */

afterEach(releaseStdioResources);

const OPENING_REPLY =
  'Knee-deep water fills the collapsed temple. Ahead, a cracked door leans in its frame.';
const LISTEN_REPLY = 'You slip on the stones, but through the crack you hear something breathing.';

function buildScript(characterId: string): ScriptedGmRun[] {
  return [
    {
      promptIncludes: ['Open the next session of the campaign', 'Rowan Ironvale'],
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
      promptIncludes: ['I wade to the cracked door and listen.', '"title": "The Flooded Ruins"'],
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
  const codex = createScriptedCodexClient();
  const session = createLiveSession(
    { OPENAI_API_KEY: 'test-key', CODEX_DM_DATA_DIR: dataDir },
    {
      campaignId: STDIO_CAMPAIGN_ID,
      dataDir,
      advancementDerivedStateLookup: stdioAdvancementDerivedStateLookup,
      createGmRuntime: (config, options) =>
        createCodexGmRuntime(config, options, codex.createClient)
    }
  );

  return { session, codex };
}

describe('golden session', () => {
  it('plays a session through the real live session and MCP server', async () => {
    const { session, codex } = await startGoldenSession();
    const characterId = await importCharacter(session, FIGHTER_TEMPLATE_ID);

    codex.queueRuns(...buildScript(characterId));

    await expect(session.runSessionOpening('new_session')).resolves.toEqual({
      output: OPENING_REPLY
    });
    await expect(session.handleInput('I wade to the cracked door and listen.')).resolves.toEqual({
      output: LISTEN_REPLY
    });
    await expect(session.handleInput('/rules initiative')).resolves.toEqual({
      output: 'Rule: Encounter Flow (initiative)'
    });
    await expect(session.handleInput('/checkpoint before-door')).resolves.toEqual({
      output: 'Checkpoint saved: before-door',
      checkpoint: { id: expect.any(String), label: 'before-door' }
    });
    expect(codex.remainingRuns()).toBe(0);

    const events = session.listEvents(100);
    const playerInput = events.find((event) => event.kind === 'player_input');
    const hiddenCheck = defined(
      codex.toolCalls.find((call) => call.name === 'resolve_check'),
      'the scripted resolve_check call'
    );

    // The turn context file carries the live turn's id to the MCP server process.
    expect(playerInput?.turnId).toEqual(expect.any(String));
    expect(events.filter((event) => event.turnId === playerInput?.turnId)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'player_input' }),
        expect.objectContaining({
          kind: 'resource_state_changed',
          visibility: 'public',
          payload: expect.objectContaining({
            subject: { kind: 'character', id: characterId },
            changeKind: 'spent'
          })
        }),
        expect.objectContaining({ kind: 'gm_response', payload: { text: LISTEN_REPLY } })
      ])
    );
    expect(events.map((event) => event.kind)).toEqual([
      'character_imported',
      'character_state_reconciled',
      'session_opening_started',
      'scene_updated',
      'session_briefing_generated',
      'session_opening_completed',
      'player_input',
      'resolution_resolved',
      'resource_state_changed',
      'gm_response',
      'rules_lookup',
      'checkpoint_saved'
    ]);

    // Hidden mechanics written by the server show up in /audit; public ones stay out of it.
    await expect(readOwnerAudit(session)).resolves.toEqual([
      { kind: 'resolution_resolved', payload: hiddenCheck.result, visibility: 'gm_hidden' }
    ]);
  });
});
