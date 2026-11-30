import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import { z } from 'zod';
import { defined, expect } from '@storywarden/shared/testing';
import { createDatabase, type GameDb } from '@storywarden/core/database';
import { migrationNames } from '@storywarden/core/testing';
import {
  callTool,
  connectMcpClient,
  createCampaignDataDir,
  FIGHTER_TEMPLATE_ID,
  releaseStdioResources,
  STDIO_CAMPAIGN_ID,
  stdioServerLaunch
} from './support/mcp-stdio';

/**
 * A player's database from before Drizzle took over the migrations: created by the old runner,
 * with an earlier, closed session in it. The MCP server opens it, adopts its migration history,
 * and its client plays the campaign's next session on it, while the earlier rows stay as they were.
 */

afterEach(releaseStdioResources);

function openDataFile(dataDir: string) {
  return createDatabase(path.join(dataDir, 'storywarden.sqlite'));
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

const importedCharacter = z.object({ characterId: z.string() });
const openedSession = z.object({ session: z.object({ id: z.string(), title: z.string() }) });
const sessionRow = z.object({ recap: z.string().nullable(), status: z.string() });
const eventRows = z.array(z.object({ kind: z.string(), turnId: z.string().nullable() }));

describe('a database from before the Drizzle migrations', () => {
  it("adopts its migration history, keeps its rows, and plays the campaign's next session", async () => {
    const dataDir = await createCampaignDataDir('River crossing', { legacy: true });
    const legacy = openDataFile(dataDir);
    seedEarlierSession(legacy);
    const earlier = readEarlierSession(legacy);
    legacy.close();

    const client = await connectMcpClient(stdioServerLaunch(dataDir));
    await callTool(client, 'choose_campaign', { campaignId: STDIO_CAMPAIGN_ID });
    const { characterId } = importedCharacter.parse(
      await callTool(client, 'import_character', { templateId: FIGHTER_TEMPLATE_ID })
    );
    const { session } = openedSession.parse(await callTool(client, 'open_session', {}));
    await callTool(client, 'resolve_check', {
      profileId: 'ability_check',
      profileArguments: { ability: 'wisdom' },
      actorSubject: { kind: 'character', id: characterId },
      actor: { source: 'hidden_roll', seed: 3 },
      target: { kind: 'dc', value: 10, visibility: 'public' }
    });
    await client.close();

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
      // The next session carries the earlier session's recap, which the old runner's rows hold.
      expect(session.title).toBe('Session 2');
      expect(
        sessionRow.parse(
          adopted.prepare('SELECT recap, status FROM sessions WHERE id = ?').get(session.id)
        )
      ).toEqual({ recap: 'We reached the river.', status: 'open' });
      const events = eventRows.parse(
        adopted
          .prepare('SELECT kind, turn_id AS turnId FROM event_log WHERE session_id = ? ORDER BY id')
          .all(session.id)
      );
      const turnId = defined(events[0]?.turnId, 'the implicit turn');
      expect(events).toEqual([
        { kind: 'implicit_turn_opened', turnId },
        { kind: 'resolution_resolved', turnId }
      ]);
    } finally {
      adopted.close();
    }
  });
});
