import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import { expect } from '../../support/expect.js';
import { createLiveSession } from '#use-cases/bootstrap.js';
import { createDatabase, runMigrations } from '#infra/db/database.js';
import { createCampaignRepository } from '#domains/campaign/campaign-repository.js';
import { createEventLog } from '#domains/audit/event-log.js';
import { createExplanationRepository } from '#domains/audit/explanation-repository.js';
import { createPolicyVersionRepository } from '#domains/campaign/policy/policy-version-repository.js';
import { createSessionRepository } from '#domains/campaign/sessions/session-repository.js';
import { createTurnRepository } from '#domains/audit/turn-repository.js';
import { createPersistentToolRegistry } from '#composition/persistent-tool-registry.js';
import { parseMcpServerArgs } from '#composition/mcp-server-process.js';
import type { AgentSessionSpec } from '#infra/ai/runtime.js';
import { createScriptedAgentRuntime } from '../../support/scripted-agent-runtime.js';
import { cleanupTempDirs, createTempDir } from './support.js';

afterEach(cleanupTempDirs);

/**
 * The registry the MCP server process builds from the launch the GM session hands the runtime, so
 * a scripted run reads the same turn context file the MCP process would.
 */
function openMcpProcessRegistry(spec: AgentSessionSpec) {
  const launch = spec.toolAccess.mcpStdio;

  if (!launch) {
    throw new Error('Expected the GM session to hand the runtime an MCP server launch');
  }

  const options = parseMcpServerArgs(launch.args.slice(3));
  const { turnContextFile } = options;

  if (!turnContextFile) {
    throw new Error('Expected the MCP server launch to name a turn context file');
  }

  return { registry: createPersistentToolRegistry(options), turnContextFile };
}

describe('createPersistentToolRegistry', () => {
  it('attributes runtime mutations using the session turn-context file', async () => {
    const dataDir = await createTempDir();
    const scripted = createScriptedAgentRuntime();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      { agentRuntime: scripted.runtime }
    );

    const { characterId } = session.characters.importTemplate('apprentice-scout');

    // The GM session writes this turn's metadata to the turn context file before the run; the
    // MCP-side registry reads it back when the run calls a tool.
    scripted.queueRuns(async ({ spec }) => {
      const { registry } = openMcpProcessRegistry(spec);

      await registry.execute('spend_resource', {
        characterId,
        resourceId: 'stamina',
        amount: 1,
        reasonCode: 'ability_used'
      });

      return 'Tamsin pushes through the brambles.';
    });
    await session.runGmTurn('I push through the brambles.');

    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    const playerInput = session.listEvents(100).find((event) => event.kind === 'player_input');

    expect(playerInput?.turnId).toEqual(expect.any(String));

    const runtimeEvent = db
      .prepare(
        `SELECT turn_id AS turnId, policy_version_id AS policyVersionId
         FROM event_log
         WHERE session_id = ?
           AND kind = 'resource_state_changed'
         ORDER BY id DESC
         LIMIT 1`
      )
      .get(session.session.id);

    expect(runtimeEvent).toEqual({
      turnId: playerInput?.turnId,
      policyVersionId: 1
    });
  });

  it('allows deterministic tool use with an empty turn-context file', async () => {
    const dataDir = await createTempDir();
    const scripted = createScriptedAgentRuntime();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      { agentRuntime: scripted.runtime }
    );

    const { characterId } = session.characters.importTemplate('apprentice-scout');
    let turnContextContents: string | undefined;
    let spent: unknown;

    // A lifecycle run has no turn, so the GM session writes an empty turn context file before it.
    scripted.queueRuns(async ({ spec }) => {
      const { registry, turnContextFile } = openMcpProcessRegistry(spec);

      turnContextContents = await fs.readFile(turnContextFile, 'utf8');
      spent = await registry.execute('spend_resource', {
        characterId,
        resourceId: 'stamina',
        amount: 1,
        reasonCode: 'ability_used'
      });

      return 'The road opens ahead.';
    });
    await session.runOpening('new_session');

    expect(turnContextContents).toBe('{}');
    expect(spent).toMatchObject({
      subject: { kind: 'character', id: characterId },
      resourceId: 'stamina',
      after: {
        currentValue: 5,
        maxValue: 6
      },
      visibility: 'public'
    });

    const runtimeEvent = createDatabase(path.join(dataDir, 'codex-dm.sqlite'))
      .prepare(
        `SELECT turn_id AS turnId, policy_version_id AS policyVersionId
         FROM event_log
         WHERE session_id = ?
           AND kind = 'resource_state_changed'
         ORDER BY id DESC
         LIMIT 1`
      )
      .get(session.session.id);

    expect(runtimeEvent).toEqual({
      turnId: null,
      policyVersionId: null
    });
  });

  it('routes narrative tools through the persistent registry and records influence explanations', async () => {
    const dataDir = await createTempDir();
    const dataFile = path.join(dataDir, 'codex-dm.sqlite');
    const db = createDatabase(dataFile);
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const sessions = createSessionRepository(db);
    const turns = createTurnRepository(db);
    const policyVersions = createPolicyVersionRepository(db);
    const explanations = createExplanationRepository(db);
    const eventLog = createEventLog(db);

    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0',
      activePolicyVersion: 1
    });
    const sessionId = sessions.create({
      campaignId,
      title: 'Session 1'
    });

    policyVersions.upsert({
      campaignId,
      version: 1,
      status: 'active',
      activatedAt: '2026-04-19T10:00:00.000Z'
    });

    const turn = turns.start({
      sessionId,
      policyVersionId: 1
    });

    const turnContextFile = path.join(dataDir, 'turn-context.json');
    await fs.writeFile(
      turnContextFile,
      JSON.stringify({
        turnId: turn.id,
        policyVersionId: turn.policyVersionId
      }),
      'utf8'
    );

    const registry = createPersistentToolRegistry({
      campaignId,
      dataFile,
      systemsRoot: path.join(process.cwd(), 'systems'),
      systemId: 'example-fantasy',
      systemVersion: '0.2.0',
      sessionId,
      turnContextFile
    });

    await registry.execute('register_narrative_ref', {
      refKind: 'npc',
      refId: 'seer',
      displayName: 'The Seer'
    });
    await registry.execute('register_narrative_ref', {
      refKind: 'npc',
      refId: 'oracle',
      displayName: 'The Oracle'
    });

    const relationship = (await registry.execute('upsert_relationship_state', {
      kind: 'trust',
      source: {
        kind: 'npc',
        id: 'seer'
      },
      target: {
        kind: 'npc',
        id: 'oracle'
      },
      summary: 'The seer trusts the oracle.'
    })) as { id: string };

    const outcomeEventId = eventLog.append(
      sessionId,
      'gm_response',
      { text: 'The omen changes the party route.' },
      'public',
      {
        turnId: turn.id,
        policyVersionId: turn.policyVersionId
      }
    );

    const influence = await registry.execute('record_narrative_influence', {
      stateIds: [relationship.id],
      outcomeEventId,
      summary: 'The omen redirects the party toward the sanctum.'
    });

    expect(influence).toMatchObject({
      decisionKind: 'narrative_influence',
      outcomeEventId,
      stateIds: [relationship.id]
    });

    expect(explanations.listByTurn(turn.id)).toEqual([
      expect.objectContaining({
        decisionKind: 'narrative_influence',
        outcomeEventId,
        stateIds: [relationship.id],
        visibility: 'owner_audit'
      })
    ]);

    expect(
      db
        .prepare(
          `SELECT kind, visibility, payload_json AS payloadJson
           FROM event_log
           WHERE session_id = ?
             AND kind IN ('narrative_ref_registered', 'relationship_state_changed', 'narrative_influence_recorded')
           ORDER BY id ASC`
        )
        .all(sessionId)
    ).toEqual([
      expect.objectContaining({
        kind: 'narrative_ref_registered',
        visibility: 'owner_audit'
      }),
      expect.objectContaining({
        kind: 'narrative_ref_registered',
        visibility: 'owner_audit'
      }),
      expect.objectContaining({
        kind: 'relationship_state_changed',
        visibility: 'public'
      }),
      expect.objectContaining({
        kind: 'narrative_influence_recorded',
        visibility: 'public'
      })
    ]);
  });

  it('omits record_narrative_influence without a turn-context file', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      { agentRuntime: createScriptedAgentRuntime().runtime }
    );

    const registry = createPersistentToolRegistry({
      campaignId: 'default-campaign',
      dataFile: path.join(dataDir, 'codex-dm.sqlite'),
      systemsRoot: path.join(process.cwd(), 'systems'),
      systemId: 'example-fantasy',
      systemVersion: '0.2.0',
      sessionId: session.session.id
    });

    expect(registry.tools.map((tool) => tool.name)).not.toContain('record_narrative_influence');
    await expect(
      registry.execute('record_narrative_influence', {
        stateIds: ['rel-1'],
        summary: 'The omen redirects the party.'
      })
    ).rejects.toThrow('Unknown tool: record_narrative_influence');
  }, 10000);
});
