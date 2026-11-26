import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { afterEach, describe, it } from 'vitest';
import { z } from 'zod';
import { expect } from '../support/expect.js';
import { createLiveSession } from '../../src/app/bootstrap.js';
import { createSystemRuntimeSupport } from '../../src/app/system-runtime-support.js';
import { visibilitySchema } from '../../src/audit/types.js';
import { createDatabase, runMigrations } from '../../src/db/database.js';
import { createCampaignRepository } from '../../src/db/repositories/campaign-repository.js';
import { createCodexGmRuntime } from '../../src/gm/codex-gm.js';
import { runtimeStateEnvelopeSchema } from '../../src/mcp/server.js';
import { loadSystemModule } from '../../src/modules/module-loader.js';
import { buildDefaultCampaignPolicyFileContents } from '../../src/policy/default-policy.js';

/**
 * Unlike `server.test.ts`, nothing here is mocked. A real live session over a temporary data
 * directory hands its MCP launch config to a stub Codex client; the test launches the MCP server
 * with exactly that command and talks to it through the real MCP SDK client over stdio, the way
 * Codex does in production. Mechanics that the server writes are then read back through the live
 * session, for example with `/audit`.
 */

const CAMPAIGN_ID = 'campaign-stdio';
const SYSTEM_MODULE_ID = 'dnd5e-basic';
const SYSTEM_MODULE_VERSION = '1.0.0';
const FIGHTER_TEMPLATE_ID = 'ironvale-fighter';

const mcpLaunchConfigSchema = z.object({
  mcp_servers: z.object({
    codex_dm: z.object({
      command: z.string(),
      args: z.array(z.string())
    })
  })
});

const characterListSchema = z.object({
  characters: z.array(
    z.object({
      id: z.string(),
      displayName: z.string()
    })
  )
});

const resourceMutationSchema = z.object({
  changeKind: z.string(),
  before: z.object({ currentValue: z.number(), maxValue: z.number() }),
  after: z.object({ currentValue: z.number(), maxValue: z.number() })
});

const ownerAuditSchema = z.array(
  z.object({
    kind: z.string(),
    payload: z.unknown(),
    visibility: visibilitySchema
  })
);

const system = loadSystemModule(
  new URL(`../../systems/${SYSTEM_MODULE_ID}/${SYSTEM_MODULE_VERSION}/`, import.meta.url)
);

const tempDirs: string[] = [];
const clients: Client[] = [];

afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.close()));
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

async function createCampaignDataDir() {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'codex-dm-mcp-stdio-'));
  tempDirs.push(dataDir);

  const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
  runMigrations(db);
  createCampaignRepository(db).ensure({
    id: CAMPAIGN_ID,
    name: 'MCP stdio integration',
    playMode: 'solo',
    systemModuleId: SYSTEM_MODULE_ID,
    systemModuleVersion: SYSTEM_MODULE_VERSION,
    locale: 'en',
    activePolicyVersion: 1
  });
  db.close();

  const policyDir = path.join(dataDir, 'campaigns', CAMPAIGN_ID, 'policy');

  await fs.mkdir(policyDir, { recursive: true });
  await fs.writeFile(
    path.join(policyDir, 'policy.v1.yaml'),
    buildDefaultCampaignPolicyFileContents({ locale: 'en', version: 1 }),
    'utf8'
  );

  return dataDir;
}

/**
 * Starts a live session for a dnd5e campaign and connects an MCP client to the server that the
 * session's GM runtime would hand to Codex.
 */
async function startLiveSessionWithMcpClient() {
  const dataDir = await createCampaignDataDir();
  let launchConfig: unknown;

  const session = createLiveSession(
    {
      OPENAI_API_KEY: 'test-key',
      CODEX_DM_DATA_DIR: dataDir
    },
    {
      campaignId: CAMPAIGN_ID,
      dataDir,
      advancementDerivedStateLookup:
        createSystemRuntimeSupport(system).advancementDerivedStateLookup,
      createGmRuntime: (config, options) =>
        createCodexGmRuntime(config, options, (_config, overrides) => {
          launchConfig = overrides?.config;

          return {
            startThread: () => ({
              run: () => Promise.reject(new Error('The stdio test never starts a Codex turn'))
            })
          };
        })
    }
  );
  const { command, args } = mcpLaunchConfigSchema.parse(launchConfig).mcp_servers.codex_dm;
  const transport = new StdioClientTransport({ command, args, stderr: 'pipe' });
  const client = new Client({ name: 'codex-dm-stdio-test', version: '0.0.0' });

  // Registered before connecting, so afterEach also stops a server whose handshake failed.
  clients.push(client);
  await client.connect(transport);

  return { session, client };
}

async function callTool(client: Client, name: string, args: Record<string, unknown>) {
  const result = await client.callTool({ name, arguments: args });

  expect(result.isError ?? false, `${name} failed: ${JSON.stringify(result.content)}`).toBe(false);

  return result.structuredContent;
}

async function readHitPoints(client: Client, characterId: string) {
  const state = runtimeStateEnvelopeSchema.parse(
    await callTool(client, 'get_character_runtime_state', { characterId })
  );

  return state.resources.find((resource) => resource.resourceId === 'hit_points');
}

async function importFighter(session: ReturnType<typeof createLiveSession>) {
  const { output } = await session.handleInput(`/character import ${FIGHTER_TEMPLATE_ID}`);
  const characterId = /^Character imported: (\S+)$/.exec(output)?.[1];

  if (!characterId) {
    throw new Error(`Unexpected /character import output: ${output}`);
  }

  return characterId;
}

async function readOwnerAudit(session: ReturnType<typeof createLiveSession>) {
  const { output } = await session.handleInput('/audit');
  const prefix = 'Audit: ';

  if (!output.startsWith(prefix)) {
    throw new Error(`Unexpected /audit output: ${output}`);
  }

  return ownerAuditSchema.parse(JSON.parse(output.slice(prefix.length)));
}

describe('MCP server over stdio', () => {
  it('lists every tool with an object input schema', async () => {
    const { client } = await startLiveSessionWithMcpClient();
    const { tools } = await client.listTools();

    expect(tools.map((tool) => tool.name)).toEqual(
      expect.arrayContaining([
        'roll_dice',
        'list_characters',
        'get_character_runtime_state',
        'spend_resource',
        'resolve_check',
        'remove_effect',
        'expire_effects',
        'apply_recovery',
        'register_narrative_ref',
        'record_narrative_influence'
      ])
    );
    for (const tool of tools) {
      expect(tool.inputSchema.type, tool.name).toBe('object');
    }
  });

  it('rolls dice deterministically', async () => {
    const { client } = await startLiveSessionWithMcpClient();

    await expect(callTool(client, 'roll_dice', { notation: '2d6+1', seed: 42 })).resolves.toEqual({
      notation: '2d6+1',
      rolls: [3, 5],
      modifier: 1,
      total: 9
    });
  });

  it('reads a character imported by the live session', async () => {
    const { session, client } = await startLiveSessionWithMcpClient();
    const characterId = await importFighter(session);

    const { characters } = characterListSchema.parse(await callTool(client, 'list_characters', {}));

    expect(characters).toEqual([
      expect.objectContaining({ id: characterId, displayName: 'Rowan Ironvale' })
    ]);
    await expect(readHitPoints(client, characterId)).resolves.toMatchObject({
      currentValue: 28,
      maxValue: 28,
      visibility: 'public'
    });
  });

  it('persists a spent resource across tool calls', async () => {
    const { session, client } = await startLiveSessionWithMcpClient();
    const characterId = await importFighter(session);

    const mutation = resourceMutationSchema.parse(
      await callTool(client, 'spend_resource', {
        characterId,
        resourceId: 'hit_points',
        amount: 5,
        reasonCode: 'goblin_scimitar_hit'
      })
    );

    expect(mutation).toEqual({
      changeKind: 'spent',
      before: { currentValue: 28, maxValue: 28 },
      after: { currentValue: 23, maxValue: 28 }
    });
    await expect(readHitPoints(client, characterId)).resolves.toMatchObject({
      currentValue: 23,
      maxValue: 28
    });
  });

  it('shows a hidden check in /audit but keeps public mechanics out of it', async () => {
    const { session, client } = await startLiveSessionWithMcpClient();
    const characterId = await importFighter(session);

    const check = await callTool(client, 'resolve_check', {
      profileId: 'ability_check',
      actorSubject: { kind: 'character', id: characterId },
      actor: { source: 'hidden_roll', seed: 7 },
      target: { kind: 'dc', value: 12, visibility: 'public' }
    });

    expect(check).toMatchObject({
      kind: 'check',
      profileId: 'ability_check',
      sourceOfResolution: 'hidden_roll',
      rollVisibility: 'hidden'
    });

    await callTool(client, 'spend_resource', {
      characterId,
      resourceId: 'hit_points',
      amount: 5,
      reasonCode: 'goblin_scimitar_hit'
    });

    await expect(readOwnerAudit(session)).resolves.toEqual([
      { kind: 'resolution_resolved', payload: check, visibility: 'gm_hidden' }
    ]);
  });

  it('lists the same tool contracts as the committed snapshot', async () => {
    const { client } = await startLiveSessionWithMcpClient();
    const { tools } = await client.listTools();
    const contracts = [...tools]
      .sort((left, right) => left.name.localeCompare(right.name))
      .map(({ name, description, inputSchema, outputSchema }) => ({
        name,
        description,
        inputSchema,
        outputSchema
      }));

    await expect(`${JSON.stringify(contracts, null, 2)}\n`).toMatchFileSnapshot(
      './__snapshots__/tools-list.json'
    );
  });

  it('promotes a narrative state over MCP', async () => {
    const { client } = await startLiveSessionWithMcpClient();
    await callTool(client, 'register_narrative_ref', {
      refKind: 'npc',
      refId: 'seer',
      displayName: 'The Seer'
    });
    await callTool(client, 'register_narrative_ref', {
      refKind: 'npc',
      refId: 'oracle',
      displayName: 'The Oracle'
    });
    const relationship = z.object({ id: z.string() }).parse(
      await callTool(client, 'upsert_relationship_state', {
        kind: 'trust',
        source: { kind: 'npc', id: 'seer' },
        target: { kind: 'npc', id: 'oracle' },
        summary: 'The seer trusts the oracle.'
      })
    );

    await expect(
      callTool(client, 'promote_narrative_state', {
        stateType: 'relationship',
        stateId: relationship.id,
        promotion: 'gm_context'
      })
    ).resolves.toEqual({
      row: expect.objectContaining({ id: relationship.id, promotion: 'gm_context' })
    });
  });
});
