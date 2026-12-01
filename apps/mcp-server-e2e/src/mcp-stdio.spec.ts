import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { afterEach, describe, it } from 'vitest';
import { z } from 'zod';
import { storedDiceRoll, storedResolution } from '@storywarden/checks/testing';
import { defined, expect } from '@storywarden/shared/testing';
import {
  callTool,
  connectMcpClient,
  createCampaignDataDir,
  createTempDir,
  FIGHTER_TEMPLATE_ID,
  importCharacter,
  openStdioSession,
  readOwnerAudit,
  releaseStdioResources,
  STDIO_CAMPAIGN_ID,
  STDIO_SESSION_ID,
  stdioServerLaunch
} from './support/mcp-stdio';
import { createLiveSession, testAppPaths } from '@storywarden/play/testing';
import { runtimeStateEnvelopeSchema } from '@storywarden/characters/testing';

/**
 * Unlike `server.spec.ts`, nothing here is mocked. A real live session opens a session over a
 * temporary data directory and imports a fighter; the test launches the built MCP server on that
 * database, opens the same session on its connection, and talks to it through the real MCP SDK
 * client over stdio, the way an MCP client does. Mechanics that the server writes are then read
 * back through the live session, for example with `/audit`. `golden-session.spec.ts` plays a
 * session over the same harness, and `host-mode.spec.ts` plays from an empty data directory.
 */

const characterListSchema = z.object({
  characters: z.array(
    z.object({
      id: z.string(),
      displayName: z.string()
    })
  )
});

const diceRollSchema = z.object({
  notation: z.string(),
  seed: z.number().int(),
  rolls: z.array(z.number().int()),
  modifier: z.number().int(),
  total: z.number().int()
});

const resourceMutationSchema = z.object({
  changeKind: z.string(),
  before: z.object({ currentValue: z.number(), maxValue: z.number() }),
  after: z.object({ currentValue: z.number(), maxValue: z.number() })
});

afterEach(releaseStdioResources);

/**
 * Starts a live session for an srd5e-basic campaign, whose GM never runs, with a fighter in it, and
 * connects an MCP client to the built server, which opens that session on its connection.
 */
async function startLiveSessionWithMcpClient(options: { cwd?: string } = {}) {
  const dataDir = await createCampaignDataDir('MCP stdio integration');
  const session = await createLiveSession(
    { STORYWARDEN_DATA_DIR: dataDir },
    { ...testAppPaths, campaignId: STDIO_CAMPAIGN_ID, sessionId: STDIO_SESSION_ID, dataDir }
  );
  const characterId = await importCharacter(session, FIGHTER_TEMPLATE_ID);
  const client = await connectMcpClient(stdioServerLaunch(dataDir), options);
  await openStdioSession(client);

  return { session, client, characterId };
}

async function readHitPoints(client: Client, characterId: string) {
  const state = runtimeStateEnvelopeSchema.parse(
    await callTool(client, 'get_runtime_state', { subject: { kind: 'character', id: characterId } })
  );

  return state.resources.find((resource) => resource.resourceId === 'hit_points');
}

describe('MCP server over stdio', () => {
  it('lists every tool with an object input schema', async () => {
    const { client } = await startLiveSessionWithMcpClient();
    const { tools } = await client.listTools();

    expect(tools.map((tool) => tool.name)).toEqual(
      expect.arrayContaining([
        'list_campaigns',
        'create_campaign',
        'open_session',
        'begin_session_opening',
        'begin_turn',
        'complete_turn',
        'begin_session_wrap_up',
        'submit_campaign_draft',
        'roll_dice',
        'list_characters',
        'get_runtime_state',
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

  it("rolls dice from a seed the server draws, never the client's, and logs the roll in an implicit turn", async () => {
    const { session, client } = await startLiveSessionWithMcpClient();

    // The client asks for a seed the server never draws, as its seeds run from 0 to 2^31 - 1, so
    // the roll shows whose seed it used, whatever the server drew.
    const roll = diceRollSchema.parse(
      await callTool(client, 'roll_dice', { notation: '2d6+1', seed: -1 })
    );

    expect(roll.seed).toBeGreaterThanOrEqual(0);
    expect(roll.seed).toBeLessThan(2 ** 31);
    expect(roll).toEqual({
      notation: '2d6+1',
      seed: expect.any(Number),
      rolls: [expect.any(Number), expect.any(Number)],
      modifier: 1,
      total: roll.rolls.reduce((sum, die) => sum + die, 1)
    });
    expect(roll.rolls.every((die) => die >= 1 && die <= 6)).toBe(true);
    // The roll writes, so outside a turn it opened one, and the owner audits it with its seed and
    // the version of the algorithm that rolled it, which the client's result leaves out.
    const turnId = defined(
      session.listEvents().find((event) => event.kind === 'implicit_turn_opened')?.turnId,
      'the implicit turn'
    );
    await expect(readOwnerAudit(session)).resolves.toEqual([
      { kind: 'dice_rolled', turnId, payload: storedDiceRoll(roll), visibility: 'owner_audit' },
      {
        kind: 'implicit_turn_opened',
        turnId,
        payload: { tool: 'roll_dice' },
        visibility: 'owner_audit'
      }
    ]);
  });

  it('serves tools when launched from a working directory outside the repository', async () => {
    const cwd = await createTempDir('storywarden-mcp-cwd-');
    const { client } = await startLiveSessionWithMcpClient({ cwd });

    await expect(callTool(client, 'roll_dice', { notation: '2d6+1' })).resolves.toMatchObject({
      notation: '2d6+1',
      modifier: 1
    });
  });

  it('reads a character imported by the live session', async () => {
    const { client, characterId } = await startLiveSessionWithMcpClient();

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
    const { client, characterId } = await startLiveSessionWithMcpClient();

    const mutation = resourceMutationSchema.parse(
      await callTool(client, 'spend_resource', {
        subject: { kind: 'character', id: characterId },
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
    const { session, client, characterId } = await startLiveSessionWithMcpClient();

    const check = await callTool(client, 'resolve_check', {
      profileId: 'ability_check',
      profileArguments: { ability: 'wisdom' },
      actorSubject: { kind: 'character', id: characterId },
      actor: { source: 'hidden_roll' },
      target: { kind: 'dc', value: 12, visibility: 'public' }
    });

    expect(check).toMatchObject({
      kind: 'check',
      profileId: 'ability_check',
      profileArguments: { ability: 'wisdom' },
      sourceOfResolution: 'hidden_roll',
      rollVisibility: 'hidden'
    });

    await callTool(client, 'spend_resource', {
      subject: { kind: 'character', id: characterId },
      resourceId: 'hit_points',
      amount: 5,
      reasonCode: 'goblin_scimitar_hit'
    });

    // The check opened the implicit turn the spend ran in too, and the audit lists where it opened.
    const turnId = defined(
      session.listEvents().find((event) => event.kind === 'implicit_turn_opened')?.turnId,
      'the implicit turn'
    );
    await expect(readOwnerAudit(session)).resolves.toEqual([
      {
        kind: 'resolution_resolved',
        turnId,
        payload: storedResolution(check),
        visibility: 'gm_hidden'
      },
      {
        kind: 'implicit_turn_opened',
        turnId,
        payload: { tool: 'resolve_check' },
        visibility: 'owner_audit'
      }
    ]);
  });

  it('lists the same tool contracts as the committed snapshot', async () => {
    const { client } = await startLiveSessionWithMcpClient();
    const { tools } = await client.listTools();
    const contracts = [...tools]
      .sort((left, right) => left.name.localeCompare(right.name))
      .map(({ name, description, annotations, inputSchema, outputSchema }) => ({
        name,
        description,
        annotations,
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
