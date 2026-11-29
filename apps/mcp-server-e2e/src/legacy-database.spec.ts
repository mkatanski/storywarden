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
  STDIO_CAMPAIGN_ID,
  STDIO_SESSION_ID,
  stdioServerLaunch
} from './support/mcp-stdio';
import { createScriptedStdioGm } from './support/scripted-stdio-gm';
import { createLiveSession, testAppPaths } from '@storywarden/play/testing';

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
    const characterId = await importCharacter(session, FIGHTER_TEMPLATE_ID);

    gm.queueRuns(
      {
        inputIncludes: ['Open the next session of the campaign'],
        toolCalls: [],
        reply: OPENING_REPLY
      },
      {
        inputIncludes: ['I listen for the ferryman.'],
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
    expect(gm.remainingRuns()).toBe(0);

    // The MCP server process wrote the hidden roll into the session's event log.
    const hiddenCheck = defined(
      gm.toolCalls.find((call) => call.name === 'resolve_check'),
      'the scripted resolve_check call'
    );
    // It ran as an external GM, so the check opened an implicit turn, which the audit lists too.
    await expect(readOwnerAudit(session)).resolves.toEqual([
      { kind: 'resolution_resolved', payload: hiddenCheck.result, visibility: 'gm_hidden' },
      {
        kind: 'implicit_turn_opened',
        payload: { tool: 'resolve_check' },
        visibility: 'owner_audit'
      }
    ]);

    const adopted = openDataFile(dataDir);

    try {
      expect(readEarlierSession(adopted)).toEqual(earlier);
      expect(
        adopted
          .prepare('SELECT name FROM __drizzle_migrations ORDER BY id')
          .all()
          .map((row) => row.name)
      ).toEqual(migrationNames());
      expect(
        adopted.prepare("SELECT name FROM sqlite_master WHERE name = 'schema_migrations'").all()
      ).toEqual([]);
    } finally {
      adopted.close();
    }
  });
});
