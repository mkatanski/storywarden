import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import { defined, expect } from '@storywarden/shared/testing';
import { createDatabase, type GameDb } from '@storywarden/core/database';
import { migrationNames } from '@storywarden/core/testing';
import {
  createCampaignDataDir,
  FIGHTER_TEMPLATE_ID,
  importCharacter,
  readOwnerAudit,
  releaseStdioResources,
  STDIO_CAMPAIGN_ID
} from './support/mcp-stdio';
import { createScriptedCodexClient } from './support/scripted-codex';
import { createLiveSession, testAppPaths } from '@storywarden/play/testing';
import { CodexRuntime } from '@storywarden/core/ai';

/**
 * A player's database from before Drizzle took over the migrations: created by the old runner,
 * with an earlier session in it. The live session and the MCP server process open it, adopt its
 * migration history, and play a turn on it, while its rows stay as they were.
 */

afterEach(releaseStdioResources);

const OPENING_REPLY = 'The ferry creaks against the jetty. The fog hides the far bank.';
const TURN_REPLY = 'You listen. Somewhere in the fog, oars dip and rise.';

function openDataFile(dataDir: string) {
  return createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
}

/** Writes an earlier, closed session of the campaign and one of its events, as play left them. */
function seedEarlierSession(db: GameDb) {
  db.exec(`
    INSERT INTO sessions (id, campaign_id, title, recap, status, closed_at)
    VALUES ('session-earlier', '${STDIO_CAMPAIGN_ID}', 'The Jetty', 'We reached the river.',
            'closed', '2026-11-01 20:00:00');
    INSERT INTO event_log (session_id, kind, payload_json, visibility)
    VALUES ('session-earlier', 'gm_response', '{"text":"The river is wide."}', 'public');
  `);
}

function readEarlierSession(db: GameDb) {
  return {
    session: db.prepare("SELECT * FROM sessions WHERE id = 'session-earlier'").get(),
    events: db.prepare("SELECT * FROM event_log WHERE session_id = 'session-earlier'").all()
  };
}

describe('a database from before the Drizzle migrations', () => {
  it('adopts its migration history, keeps its rows, and plays a turn', async () => {
    const dataDir = await createCampaignDataDir('River crossing', { legacy: true });
    const legacy = openDataFile(dataDir);
    seedEarlierSession(legacy);
    const earlier = readEarlierSession(legacy);
    legacy.close();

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
    const characterId = await importCharacter(session, FIGHTER_TEMPLATE_ID);

    codex.queueRuns(
      {
        promptIncludes: ['Open the next session of the campaign'],
        toolCalls: [],
        reply: OPENING_REPLY
      },
      {
        promptIncludes: ['I listen for the ferryman.'],
        toolCalls: [
          {
            name: 'resolve_check',
            arguments: {
              profileId: 'ability_check',
              actorSubject: { kind: 'character', id: characterId },
              actor: { source: 'hidden_roll', seed: 3 },
              target: { kind: 'dc', value: 10, visibility: 'public' }
            }
          }
        ],
        reply: TURN_REPLY
      }
    );

    await expect(session.runOpening('new_session')).resolves.toEqual({ text: OPENING_REPLY });
    await expect(session.runGmTurn('I listen for the ferryman.')).resolves.toEqual({
      text: TURN_REPLY
    });
    expect(codex.remainingRuns()).toBe(0);

    // The MCP server process wrote the hidden roll into the turn's event log.
    const hiddenCheck = defined(
      codex.toolCalls.find((call) => call.name === 'resolve_check'),
      'the scripted resolve_check call'
    );
    await expect(readOwnerAudit(session)).resolves.toEqual([
      { kind: 'resolution_resolved', payload: hiddenCheck.result, visibility: 'gm_hidden' }
    ]);

    const adopted = openDataFile(dataDir);

    try {
      expect(readEarlierSession(adopted)).toEqual(earlier);
      expect(
        adopted.prepare('SELECT name FROM __drizzle_migrations ORDER BY id').pluck().all()
      ).toEqual(migrationNames());
      expect(
        adopted.prepare("SELECT name FROM sqlite_master WHERE name = 'schema_migrations'").all()
      ).toEqual([]);
    } finally {
      adopted.close();
    }
  });
});
