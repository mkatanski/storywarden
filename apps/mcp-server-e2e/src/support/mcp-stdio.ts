import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { z } from 'zod';
import { expect } from '@storywarden/shared/testing';
import { REPO_SYSTEMS_ROOT } from '@storywarden/game-systems/testing';
import type { createLiveSession } from '@storywarden/play/testing';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import {
  DrizzleCampaignRepository,
  buildDefaultCampaignPolicyFileContents
} from '@storywarden/campaigns/testing';
import { migrateTheLegacyWay, drizzleDatabaseOn } from '@storywarden/core/testing';

/**
 * Shared harness for tests that run the built MCP server as a child process over stdio, against a
 * temporary data directory, the way an MCP client launches it. Call `releaseStdioResources` in
 * `afterEach`.
 */

export type LiveSession = Awaited<ReturnType<typeof createLiveSession>>;

export const STDIO_CAMPAIGN_ID = 'campaign-stdio';
/** The session of the stdio campaign that the specs open and the server serves. */
export const STDIO_SESSION_ID = 'session-stdio';
const STDIO_SYSTEM_MODULE_ID = 'srd5e-basic';
const STDIO_SYSTEM_MODULE_VERSION = '1.0.0';
export const FIGHTER_TEMPLATE_ID = 'ironvale-fighter';

/** The built MCP server, which the e2e target builds first (`@storywarden/mcp-server:build`). */
export const BUILT_MCP_SERVER_ENTRY = fileURLToPath(
  new URL('../../../mcp-server/dist/main.js', import.meta.url)
);

/** The command and arguments an MCP client starts the server with. */
export type McpServerLaunch = { command: string; args: string[] };

const tempDirs: string[] = [];
const clients: Client[] = [];

/** Stops every MCP server the test started and removes its temporary data directories. */
export async function releaseStdioResources() {
  await Promise.all(clients.splice(0).map((client) => client.close()));
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
}

/** An empty temporary directory, removed by `releaseStdioResources`. */
export async function createTempDir(prefix: string) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);

  return dir;
}

/**
 * A temporary data directory holding one srd5e-basic campaign and its first policy file. With
 * `legacy`, the database is migrated the way the runner before Drizzle did, like a player's
 * database from before the takeover.
 */
export async function createCampaignDataDir(
  campaignName: string,
  options: { legacy?: boolean } = {}
) {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'storywarden-mcp-stdio-'));
  tempDirs.push(dataDir);

  const db = createDatabase(path.join(dataDir, 'storywarden.sqlite'));
  if (options.legacy) {
    migrateTheLegacyWay(db);
  } else {
    runMigrations(db);
  }
  new DrizzleCampaignRepository(drizzleDatabaseOn(db)).ensure({
    id: STDIO_CAMPAIGN_ID,
    name: campaignName,
    playMode: 'solo',
    systemModuleId: STDIO_SYSTEM_MODULE_ID,
    systemModuleVersion: STDIO_SYSTEM_MODULE_VERSION,
    locale: 'en',
    activePolicyVersion: 1
  });
  db.close();

  const policyDir = path.join(dataDir, 'campaigns', STDIO_CAMPAIGN_ID, 'policy');

  await fs.mkdir(policyDir, { recursive: true });
  await fs.writeFile(
    path.join(policyDir, 'policy.v1.yaml'),
    buildDefaultCampaignPolicyFileContents({ locale: 'en', version: 1 }),
    'utf8'
  );

  return dataDir;
}

/**
 * The launch of the built server on the database in `dataDir` and the repository's system modules,
 * with both paths named: the current Node binary runs the server, which serves every campaign of
 * the database.
 */
export function stdioServerLaunch(dataDir: string): McpServerLaunch {
  return {
    command: process.execPath,
    args: [
      BUILT_MCP_SERVER_ENTRY,
      '--stdio',
      '--data-file',
      path.join(dataDir, 'storywarden.sqlite'),
      '--systems-root',
      REPO_SYSTEMS_ROOT
    ]
  };
}

/**
 * Launches the MCP server with `launch` and connects the real MCP SDK client over stdio. The
 * server inherits only the SDK's safe default variables (`HOME`, `PATH` and a few more), and `env`
 * adds to them.
 */
export async function connectMcpClient(
  launch: McpServerLaunch,
  options: { cwd?: string; env?: Record<string, string> } = {}
) {
  const transport = new StdioClientTransport({ ...launch, ...options, stderr: 'pipe' });
  const client = new Client({ name: 'storywarden-stdio-test', version: '0.0.0' });

  // Registered before connecting, so cleanup also stops a server whose handshake failed.
  clients.push(client);
  await client.connect(transport);

  return client;
}

/** Calls one tool and fails the test when the server reports an error. */
export async function callTool(client: Client, name: string, args: Record<string, unknown>) {
  const result = await client.callTool({ name, arguments: args });

  expect(result.isError ?? false, `${name} failed: ${JSON.stringify(result.content)}`).toBe(false);

  return result.structuredContent;
}

/**
 * Chooses the stdio campaign on the client's connection and opens its session, the one a live
 * session of the specs opened, as a client's model does before it plays.
 */
export async function openStdioSession(client: Client) {
  await callTool(client, 'choose_campaign', { campaignId: STDIO_CAMPAIGN_ID });
  return callTool(client, 'open_session', {});
}

const eventRows = z.array(
  z.object({
    kind: z.string(),
    turnId: z.string().nullable(),
    visibility: z.string(),
    payloadJson: z.string()
  })
);
const turnRows = z.array(z.object({ id: z.string(), status: z.string() }));

/**
 * The session's events, oldest first, with their payloads, and its turns in order, read from the
 * database file once the server that wrote them has stopped.
 */
export function readSessionRecords(databaseFile: string, sessionId: string) {
  const db = createDatabase(databaseFile);

  try {
    return {
      events: eventRows
        .parse(
          db
            .prepare(
              `SELECT kind, turn_id AS turnId, visibility, payload_json AS payloadJson
               FROM event_log WHERE session_id = ? ORDER BY id`
            )
            .all(sessionId)
        )
        .map(({ payloadJson, ...event }) => ({
          ...event,
          payload: z.unknown().parse(JSON.parse(payloadJson))
        })),
      turns: turnRows.parse(
        db
          .prepare('SELECT id, status FROM turns WHERE session_id = ? ORDER BY sequence')
          .all(sessionId)
      )
    };
  } finally {
    db.close();
  }
}

/** Imports a bundled character template through the live session's characters. */
export async function importCharacter(session: LiveSession, templateId: string) {
  return (await session.characters.importTemplate(templateId)).characterId;
}

/**
 * The hidden-mechanics entries of a session's audit, a live session's or a facade session
 * handle's, as the audit presenter shows them: structured explanations as they are, other events
 * as their kind, their turn if they belong to one, their payload and their visibility.
 */
export async function readOwnerAudit(session: Pick<LiveSession, 'getAudit'>) {
  return (await session.getAudit()).map((entry) => {
    if ('explanationRef' in entry) {
      return entry;
    }

    const { kind, turnId, payload, visibility } = entry;

    return turnId === null ? { kind, payload, visibility } : { kind, turnId, payload, visibility };
  });
}
