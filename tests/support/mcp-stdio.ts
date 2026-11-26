import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { z } from 'zod';
import { expect } from './expect.js';
import type { createLiveSession } from '../../src/app/bootstrap.js';
import { createSystemRuntimeSupport } from '../../src/app/system-runtime-support.js';
import { visibilitySchema } from '../../src/audit/types.js';
import { createDatabase, runMigrations } from '../../src/db/database.js';
import { createCampaignRepository } from '../../src/db/repositories/campaign-repository.js';
import { loadSystemModule } from '../../src/modules/module-loader.js';
import { buildDefaultCampaignPolicyFileContents } from '../../src/policy/default-policy.js';

/**
 * Shared harness for tests that run the real MCP server as a child process over stdio, against a
 * temporary data directory, the way Codex launches it in production. Call `releaseStdioResources`
 * in `afterEach`.
 */

export type LiveSession = ReturnType<typeof createLiveSession>;

export const STDIO_CAMPAIGN_ID = 'campaign-stdio';
export const STDIO_SYSTEM_MODULE_ID = 'dnd5e-basic';
export const STDIO_SYSTEM_MODULE_VERSION = '1.0.0';
export const FIGHTER_TEMPLATE_ID = 'ironvale-fighter';

const mcpLaunchConfigSchema = z.object({
  mcp_servers: z.object({
    codex_dm: z.object({
      command: z.string(),
      args: z.array(z.string())
    })
  })
});

const ownerAuditSchema = z.array(
  z.object({
    kind: z.string(),
    payload: z.unknown(),
    visibility: visibilitySchema
  })
);

export const stdioSystem = loadSystemModule(
  new URL(
    `../../systems/${STDIO_SYSTEM_MODULE_ID}/${STDIO_SYSTEM_MODULE_VERSION}/`,
    import.meta.url
  )
);

/** The lookup a live session over the stdio campaign's system module needs. */
export const stdioAdvancementDerivedStateLookup =
  createSystemRuntimeSupport(stdioSystem).advancementDerivedStateLookup;

const tempDirs: string[] = [];
const clients: Client[] = [];

/** Stops every MCP server the test started and removes its temporary data directories. */
export async function releaseStdioResources() {
  await Promise.all(clients.splice(0).map((client) => client.close()));
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
}

/** A temporary data directory holding one dnd5e campaign and its first policy file. */
export async function createCampaignDataDir(campaignName: string) {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'codex-dm-mcp-stdio-'));
  tempDirs.push(dataDir);

  const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
  runMigrations(db);
  createCampaignRepository(db).ensure({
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

/** The command and arguments that a GM runtime's Codex config tells Codex to launch. */
export function parseMcpLaunchConfig(codexConfig: unknown) {
  return mcpLaunchConfigSchema.parse(codexConfig).mcp_servers.codex_dm;
}

/** Launches the MCP server with that command and connects the real MCP SDK client over stdio. */
export async function connectMcpClient(launch: { command: string; args: string[] }) {
  const transport = new StdioClientTransport({ ...launch, stderr: 'pipe' });
  const client = new Client({ name: 'codex-dm-stdio-test', version: '0.0.0' });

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

/** Imports a bundled character template through the live session's `/character import`. */
export async function importCharacter(session: LiveSession, templateId: string) {
  const { output } = await session.handleInput(`/character import ${templateId}`);
  const characterId = /^Character imported: (\S+)$/.exec(output)?.[1];

  if (!characterId) {
    throw new Error(`Unexpected /character import output: ${output}`);
  }

  return characterId;
}

/** The hidden-mechanics entries that the live session's `/audit` shows. */
export async function readOwnerAudit(session: LiveSession) {
  const { output } = await session.handleInput('/audit');
  const prefix = 'Audit: ';

  if (!output.startsWith(prefix)) {
    throw new Error(`Unexpected /audit output: ${output}`);
  }

  return ownerAuditSchema.parse(JSON.parse(output.slice(prefix.length)));
}
