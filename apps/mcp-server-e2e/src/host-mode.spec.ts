import { afterEach, describe, it } from 'vitest';
import { z } from 'zod';
import { defined, expect } from '@storywarden/shared/testing';
import { databaseFileIn, resolveDataDir } from '@storywarden/core/config';
import { createDatabase } from '@storywarden/core/database';
import {
  BUILT_MCP_SERVER_ENTRY,
  callTool,
  connectMcpClient,
  createTempDir,
  FIGHTER_TEMPLATE_ID,
  releaseStdioResources
} from './support/mcp-stdio';

/**
 * The server as Claude Desktop starts it: no argument, the folder `/`, a home folder with no data
 * yet, and no session. The client's model creates a campaign, imports a character, opens a session and runs a
 * mechanic, all over stdio; the session's events, read back from the per-user database, carry the
 * implicit turn the server opened for the mechanic, and the owner's audit tool shows a hidden
 * mechanic with that turn.
 */

afterEach(releaseStdioResources);

const createdCampaign = z.object({ campaign: z.object({ id: z.string() }) });
const importedCharacter = z.object({ characterId: z.string() });
const openedSession = z.object({
  session: z.object({ id: z.string(), title: z.string(), resumed: z.boolean() })
});
const templateList = z.object({ templates: z.array(z.object({ id: z.string() })) });
const ownerAudit = z.object({ entries: z.array(z.object({ turnId: z.string().nullable() })) });
const eventRows = z.array(z.object({ kind: z.string(), turnId: z.string().nullable() }));
const turnRows = z.array(z.object({ id: z.string(), status: z.string() }));

/** A hidden ability check of the character, against a public DC. */
function hiddenCheckOf(characterId: string) {
  return {
    profileId: 'ability_check',
    actorSubject: { kind: 'character', id: characterId },
    actor: { source: 'hidden_roll', seed: 7 },
    target: { kind: 'dc', value: 12, visibility: 'public' }
  };
}

/**
 * Starts the built server as Claude Desktop does: with no argument at all, in the folder `/`, and
 * here with a home folder of its own.
 */
async function startWithoutArguments() {
  const homeDir = await createTempDir('codex-dm-mcp-host-home-');
  const client = await connectMcpClient(
    { command: process.execPath, args: [BUILT_MCP_SERVER_ENTRY] },
    { cwd: '/', env: { HOME: homeDir } }
  );

  return { client, dataDir: resolveDataDir({}, { platform: process.platform, homeDir }) };
}

/** The session's events and turns, read from the database file once the server has stopped. */
function readSession(dataDir: string, sessionId: string) {
  const db = createDatabase(databaseFileIn(dataDir));

  try {
    return {
      events: eventRows.parse(
        db
          .prepare('SELECT kind, turn_id AS turnId FROM event_log WHERE session_id = ? ORDER BY id')
          .all(sessionId)
      ),
      turns: turnRows.parse(
        db.prepare('SELECT id, status FROM turns WHERE session_id = ?').all(sessionId)
      )
    };
  } finally {
    db.close();
  }
}

describe('the MCP server in host mode', () => {
  it('creates a campaign, imports a character, opens a session and runs a mechanic in an implicit turn', async () => {
    const { client, dataDir } = await startWithoutArguments();

    // Every session tool is listed from the start, and names the tool to call first.
    const early = await client.callTool({ name: 'get_scene_state', arguments: {} });
    expect(early.isError).toBe(true);
    expect(JSON.stringify(early.content)).toContain('No session is open: call open_session first.');

    const { campaign } = createdCampaign.parse(
      await callTool(client, 'create_campaign', {
        systemId: 'dnd5e-basic',
        systemVersion: '1.0.0',
        name: 'Briarwood',
        playMode: 'solo'
      })
    );
    const { templates } = templateList.parse(
      await callTool(client, 'list_character_templates', {})
    );
    expect(templates.map((template) => template.id)).toContain(FIGHTER_TEMPLATE_ID);
    const { characterId } = importedCharacter.parse(
      await callTool(client, 'import_character', { templateId: FIGHTER_TEMPLATE_ID })
    );
    const { session } = openedSession.parse(await callTool(client, 'open_session', {}));
    expect(session).toMatchObject({ title: 'Session 1', resumed: false });

    await expect(
      callTool(client, 'resolve_check', hiddenCheckOf(characterId))
    ).resolves.toMatchObject({ kind: 'check', rollVisibility: 'hidden' });
    await expect(callTool(client, 'get_play_status', {})).resolves.toMatchObject({
      campaign: { id: campaign.id, name: 'Briarwood' },
      session: { id: session.id }
    });
    await client.close();

    const { events, turns } = readSession(dataDir, session.id);
    const turnId = defined(turns[0], 'implicit turn').id;
    expect(turns).toEqual([{ id: turnId, status: 'in_progress' }]);
    expect(events).toEqual([
      { kind: 'implicit_turn_opened', turnId },
      { kind: 'resolution_resolved', turnId }
    ]);
  });

  it('shows the owner a hidden check in the audit, with the turn that explain_turn explains', async () => {
    const { client } = await startWithoutArguments();
    await callTool(client, 'create_campaign', {
      systemId: 'dnd5e-basic',
      systemVersion: '1.0.0',
      name: 'Briarwood',
      playMode: 'solo'
    });
    const { characterId } = importedCharacter.parse(
      await callTool(client, 'import_character', { templateId: FIGHTER_TEMPLATE_ID })
    );
    await callTool(client, 'open_session', {});
    const check = await callTool(client, 'resolve_check', hiddenCheckOf(characterId));

    const audit = await callTool(client, 'get_owner_audit', {});
    const turnId = defined(ownerAudit.parse(audit).entries[0]?.turnId, 'the implicit turn');

    // The audit reveals the hidden roll, with the implicit turn its call ran in.
    const entries = [
      expect.objectContaining({
        kind: 'resolution_resolved',
        turnId,
        payload: check,
        visibility: 'gm_hidden'
      }),
      expect.objectContaining({
        kind: 'implicit_turn_opened',
        turnId,
        payload: { tool: 'resolve_check' },
        visibility: 'owner_audit'
      })
    ];
    expect(audit).toEqual({ entries });
    await expect(callTool(client, 'explain_turn', { turn: turnId })).resolves.toEqual({
      explanation: expect.objectContaining({
        turnId,
        sequence: 1,
        playerInputEventId: null,
        gmResponseEventId: null,
        audit: entries
      })
    });
  });
});
