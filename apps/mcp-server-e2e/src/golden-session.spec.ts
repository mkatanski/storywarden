import { afterEach, describe, it } from 'vitest';
import { defined, expect } from '@storywarden/shared/testing';
import {
  createCampaignDataDir,
  FIGHTER_TEMPLATE_ID,
  importCharacter,
  readOwnerAudit,
  releaseStdioResources,
  STDIO_CAMPAIGN_ID
} from './support/mcp-stdio';
import { createScriptedCodexClient, type ScriptedGmRun } from './support/scripted-codex';
import { createLiveSession, testAppPaths } from '@storywarden/play/testing';
import { CodexRuntime } from '@storywarden/core/ai';

/**
 * A short solo session played end to end. Only the model is scripted: a stand-in for the Codex SDK
 * client replays the GM's tool calls and replies. Everything below it is production code. The live
 * session builds each GM prompt and turn context, the GM session writes the turn context file, the
 * Codex adapter (`CodexRuntime`) hands the stand-in its real MCP launch config, and
 * every GM run launches the MCP server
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
  const env = { OPENAI_API_KEY: 'test-key', CODEX_DM_DATA_DIR: dataDir };
  const session = await createLiveSession(env, {
    ...testAppPaths,
    campaignId: STDIO_CAMPAIGN_ID,
    dataDir,
    agentRuntime: new CodexRuntime(
      {
        provider: 'codex',
        auth: { kind: 'subscription' },
        model: 'gpt-6.2-sol',
        reasoningEffort: 'medium'
      },
      codex.createClient
    )
  });

  return { session, codex };
}

describe('golden session', () => {
  it('plays a session through the real live session and MCP server', async () => {
    const { session, codex } = await startGoldenSession();
    const characterId = await importCharacter(session, FIGHTER_TEMPLATE_ID);

    codex.queueRuns(...buildScript(characterId));

    await expect(session.runOpening('new_session')).resolves.toEqual({ text: OPENING_REPLY });
    await expect(session.runGmTurn('I wade to the cracked door and listen.')).resolves.toEqual({
      text: LISTEN_REPLY
    });
    await expect(session.searchRules('initiative')).resolves.toEqual({ title: 'Encounter Flow' });
    await expect(session.saveCheckpoint('before-door')).resolves.toEqual({
      id: expect.any(String),
      label: 'before-door'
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
        expect.objectContaining({ kind: 'resolution_resolved', visibility: 'gm_hidden' }),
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

    // Hidden mechanics written by the server show up in the audit; public ones stay out of it.
    await expect(readOwnerAudit(session)).resolves.toEqual([
      { kind: 'resolution_resolved', payload: hiddenCheck.result, visibility: 'gm_hidden' }
    ]);
    // The hidden check carries the turn it was rolled in, so that turn's explanation lists it.
    await expect(session.explainTurn('latest')).resolves.toEqual(
      expect.objectContaining({
        turnId: playerInput?.turnId,
        audit: [
          expect.objectContaining({
            kind: 'resolution_resolved',
            payload: hiddenCheck.result,
            visibility: 'gm_hidden'
          })
        ]
      })
    );
  });
});
