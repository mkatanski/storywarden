import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { afterEach, describe, it } from 'vitest';
import { z } from 'zod';
import { expect } from '../../support/expect.js';
import {
  callTool,
  connectMcpClient,
  createCampaignDataDir,
  createTempDir,
  FIGHTER_TEMPLATE_ID,
  importCharacter,
  parseMcpLaunchConfig,
  readOwnerAudit,
  releaseStdioResources,
  STDIO_CAMPAIGN_ID,
  stdioAdvancementDerivedStateLookup
} from '../../support/mcp-stdio.js';
import { createLiveSession } from '#use-cases/bootstrap.js';
import { createCodexAgentRuntime } from '#infra/ai/adapters/codex/codex-runtime.js';
import { loadConfig } from '#infra/config/env.js';
import { runtimeStateEnvelopeSchema } from '#tools/runtime-state.js';
import { testAppPaths } from '../../support/app-paths.js';

/**
 * Unlike `server.test.ts`, nothing here is mocked. A real live session over a temporary data
 * directory hands its MCP launch config to a stub Codex client; the test launches the MCP server
 * with exactly that command and talks to it through the real MCP SDK client over stdio, the way
 * Codex does in production. Mechanics that the server writes are then read back through the live
 * session, for example with `/audit`. `tests/e2e/golden-session.test.ts` plays a whole session
 * over the same harness.
 */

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

afterEach(releaseStdioResources);

/**
 * Starts a live session for a dnd5e campaign and connects an MCP client to the server that the
 * session's GM would hand to Codex.
 */
async function startLiveSessionWithMcpClient(options: { cwd?: string } = {}) {
  const dataDir = await createCampaignDataDir('MCP stdio integration');
  let launchConfig: unknown;

  const env = { OPENAI_API_KEY: 'test-key', CODEX_DM_DATA_DIR: dataDir };
  const session = createLiveSession(env, {
    ...testAppPaths,
    campaignId: STDIO_CAMPAIGN_ID,
    dataDir,
    advancementDerivedStateLookup: stdioAdvancementDerivedStateLookup,
    agentRuntime: createCodexAgentRuntime(loadConfig(env).ai, (_config, overrides) => {
      launchConfig = overrides?.config;

      return {
        startThread: () => ({
          run: () => Promise.reject(new Error('The stdio test never starts a Codex turn'))
        })
      };
    })
  });
  const client = await connectMcpClient(parseMcpLaunchConfig(launchConfig), options);

  return { session, client };
}

async function readHitPoints(client: Client, characterId: string) {
  const state = runtimeStateEnvelopeSchema.parse(
    await callTool(client, 'get_character_runtime_state', { characterId })
  );

  return state.resources.find((resource) => resource.resourceId === 'hit_points');
}

const importFighter = (session: ReturnType<typeof createLiveSession>) =>
  importCharacter(session, FIGHTER_TEMPLATE_ID);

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

  it('serves tools when launched from a working directory outside the repository', async () => {
    const cwd = await createTempDir('codex-dm-mcp-cwd-');
    const { client } = await startLiveSessionWithMcpClient({ cwd });

    await expect(callTool(client, 'roll_dice', { notation: '2d6+1', seed: 42 })).resolves.toEqual({
      notation: '2d6+1',
      rolls: [3, 5],
      modifier: 1,
      total: 9
    });
  });

  it('reads a character imported by the live session', async () => {
    const { session, client } = await startLiveSessionWithMcpClient();
    const characterId = importFighter(session);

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
    const characterId = importFighter(session);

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

  it('records a hidden check in the owner audit but keeps public mechanics out of it', async () => {
    const { session, client } = await startLiveSessionWithMcpClient();
    const characterId = importFighter(session);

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

    expect(readOwnerAudit(session)).toEqual([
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
