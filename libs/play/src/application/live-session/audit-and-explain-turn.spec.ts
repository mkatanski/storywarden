import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import * as z from 'zod';
import { expect } from '@storywarden/shared/testing';
import { parseGmInput } from '../../testing/gm-input';
import { openMcpProcessRegistry } from '../../testing/mcp-process-registry';
import {
  createScriptedAgentRuntime,
  gameDatabaseOn,
  drizzleDatabaseOn
} from '@storywarden/core/testing';
import { createLiveSession } from '../../live-session.entry';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import {
  buildDefaultCampaignPolicyFileContents,
  SqliteCampaignRepository,
  SqliteSessionRepository
} from '@storywarden/campaigns/testing';
import {
  DrizzleExplanationRepository,
  DrizzleTurnRepository,
  DrizzleEventLogRepository
} from '@storywarden/audit/testing';
import { SqlitePendingNarrativeInfluenceRepository } from '@storywarden/narrative/testing';
import { cleanupTempDirs, createTempDir } from '../../testing/live-session-fixture';
import { testAppPaths } from '../../testing/app-paths';
import { closeToolRegistries } from '../../testing/tool-registries';

afterEach(closeToolRegistries);
afterEach(cleanupTempDirs);

/** A GM that answers every run with the player input, as the old narration callbacks did. */
function createEchoGm() {
  return createScriptedAgentRuntime({
    respond: ({ input }) => `Narrated: ${parseGmInput(input).request}`
  });
}

describe('createLiveSession', () => {
  it('returns no audit entries when no hidden mechanics exist', async () => {
    const dataDir = await createTempDir();
    const session = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      { ...testAppPaths, agentRuntime: createEchoGm().runtime }
    );

    expect(session.getAudit()).toEqual([]);
  });

  it('returns structured explanation entries from getAudit', async () => {
    const dataDir = await createTempDir();
    const session = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      { ...testAppPaths, agentRuntime: createEchoGm().runtime }
    );

    await session.runGmTurn('Open the sealed door.');

    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    const database = drizzleDatabaseOn(db);
    const turns = new DrizzleTurnRepository(database);
    const explanations = new DrizzleExplanationRepository(database);
    const latestTurn = turns.getLatestForSession(session.session.id);

    if (!latestTurn) {
      throw new Error('Expected a recorded turn');
    }

    explanations.create({
      explanationRef: 'exp-hidden-dc',
      eventId: latestTurn.playerInputEventId ?? 1,
      turnId: latestTurn.id,
      policyVersionId: latestTurn.policyVersionId,
      stateIds: ['state-hidden-door'],
      visibility: 'owner_audit',
      decisionKind: 'hidden_dc',
      summary: 'Kept the DC hidden from the table.',
      outcomeEventId: latestTurn.gmResponseEventId
    });

    expect(session.getAudit()).toEqual([
      expect.objectContaining({
        explanationRef: 'exp-hidden-dc',
        decisionKind: 'hidden_dc',
        stateIds: ['state-hidden-door'],
        turnId: latestTurn.id
      })
    ]);
  });

  it('returns owner-audit events without an explanation alongside structured explanations', async () => {
    const dataDir = await createTempDir();
    const session = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      { ...testAppPaths, agentRuntime: createEchoGm().runtime }
    );

    await session.runGmTurn('Open the sealed door.');
    session.policy.set('judgment.failForward', 'strong');

    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    const database = drizzleDatabaseOn(db);
    const turns = new DrizzleTurnRepository(database);
    const explanations = new DrizzleExplanationRepository(database);
    const latestTurn = turns.getLatestForSession(session.session.id);

    if (!latestTurn) {
      throw new Error('Expected a recorded turn');
    }

    explanations.create({
      explanationRef: 'exp-hidden-dc',
      eventId: latestTurn.playerInputEventId ?? 1,
      turnId: latestTurn.id,
      policyVersionId: latestTurn.policyVersionId,
      stateIds: ['state-hidden-door'],
      visibility: 'owner_audit',
      decisionKind: 'hidden_dc',
      summary: 'Kept the DC hidden from the table.',
      outcomeEventId: latestTurn.gmResponseEventId
    });

    const audit = session.getAudit();

    expect(audit).toHaveLength(2);
    expect(audit).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          decisionKind: 'hidden_dc',
          stateIds: ['state-hidden-door']
        }),
        expect.objectContaining({
          kind: 'policy_change',
          visibility: 'owner_audit',
          payload: expect.objectContaining({ changeKind: 'version_created' })
        })
      ])
    );
  });

  it('keeps older hidden audit entries visible after more than 20 public events', async () => {
    const dataDir = await createTempDir();
    const session = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      { ...testAppPaths, agentRuntime: createEchoGm().runtime }
    );
    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    const database = drizzleDatabaseOn(db);
    const turns = new DrizzleTurnRepository(database);
    const explanations = new DrizzleExplanationRepository(database);
    const eventLog = new DrizzleEventLogRepository(database);

    await session.runGmTurn('Inspect the hidden chamber.');

    const latestTurn = turns.getLatestForSession(session.session.id);

    if (!latestTurn) {
      throw new Error('Expected a recorded turn');
    }

    explanations.create({
      explanationRef: 'exp-older',
      eventId: latestTurn.playerInputEventId ?? 1,
      turnId: latestTurn.id,
      policyVersionId: latestTurn.policyVersionId,
      stateIds: ['state-hidden-door'],
      visibility: 'owner_audit',
      decisionKind: 'hidden_dc',
      summary: 'Kept the DC hidden from the table.',
      outcomeEventId: latestTurn.gmResponseEventId
    });

    for (let index = 1; index <= 21; index++) {
      eventLog.append(session.session.id, 'public_noise', { index });
    }

    expect(session.getAudit()).toEqual([
      expect.objectContaining({
        explanationRef: 'exp-older',
        decisionKind: 'hidden_dc',
        stateIds: ['state-hidden-door'],
        turnId: latestTurn.id
      })
    ]);
  });

  it('explains the latest turn against the captured policy version after activation moves on', async () => {
    const dataDir = await createTempDir();
    const session = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      { ...testAppPaths, agentRuntime: createScriptedAgentRuntime({ respond: () => 'ok' }).runtime }
    );

    await session.runGmTurn('Inspect the archway.');
    session.policy.set('judgment.failForward', 'strong');
    session.policy.activate(2);

    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    const database = drizzleDatabaseOn(db);
    const turns = new DrizzleTurnRepository(database);
    const explanations = new DrizzleExplanationRepository(database);
    const latestTurn = turns.getLatestForSession(session.session.id);

    if (!latestTurn) {
      throw new Error('Expected a recorded turn');
    }

    explanations.create({
      explanationRef: 'exp-passive',
      eventId: latestTurn.playerInputEventId ?? 1,
      turnId: latestTurn.id,
      policyVersionId: latestTurn.policyVersionId,
      stateIds: ['state-passive-search'],
      visibility: 'owner_audit',
      decisionKind: 'passive_notice',
      summary: 'Used a passive threshold instead of asking for a roll.',
      outcomeEventId: latestTurn.gmResponseEventId
    });

    expect(session.explainTurn('latest')).toEqual(
      expect.objectContaining({
        turnId: latestTurn.id,
        policyVersionId: latestTurn.policyVersionId,
        currentActivePolicyVersion: 2,
        explanations: [
          expect.objectContaining({
            decisionKind: 'passive_notice',
            stateIds: ['state-passive-search']
          })
        ]
      })
    );
    expect(latestTurn.policyVersionId).toBe(1);
  });

  it('keeps public narrative influence explanations visible in getAudit and explainTurn', async () => {
    const dataDir = await createTempDir();
    let relationshipStateId = '';
    const scripted = createScriptedAgentRuntime();
    scripted.queueRuns(async ({ spec }) => {
      // The tools as the MCP server process serves them: it attributes tool events to the turn in
      // the turn context file the GM session wrote before this run.
      const { registry } = await openMcpProcessRegistry(spec);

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

      const relationship = z.looseObject({ id: z.string() }).parse(
        await registry.execute('upsert_relationship_state', {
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
        })
      );
      relationshipStateId = relationship.id;

      await registry.execute('record_narrative_influence', {
        stateIds: [relationship.id],
        summary: 'The omen redirects the party toward the sanctum.'
      });

      return 'Narrative influence recorded';
    });
    const session = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      { ...testAppPaths, agentRuntime: scripted.runtime }
    );

    await expect(session.runGmTurn('Follow the omen.')).resolves.toEqual({
      text: 'Narrative influence recorded'
    });

    const influenceEntry = expect.objectContaining({
      decisionKind: 'narrative_influence',
      stateIds: [relationshipStateId],
      visibility: 'owner_audit'
    });

    expect(session.getAudit()).toEqual(expect.arrayContaining([influenceEntry]));
    expect(session.explainTurn('latest')).toEqual(
      expect.objectContaining({ explanations: [influenceEntry] })
    );

    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    const database = drizzleDatabaseOn(db);
    const turns = new DrizzleTurnRepository(database);
    const explanations = new DrizzleExplanationRepository(database);
    const latestTurn = turns.getLatestForSession(session.session.id);

    if (!latestTurn) {
      throw new Error('Expected a recorded turn');
    }

    // The MCP server process read the turn from the file, not from the model input.
    expect(
      session.listEvents().filter((event) => event.kind === 'relationship_state_changed')
    ).toEqual([
      expect.objectContaining({
        turnId: latestTurn.id,
        policyVersionId: latestTurn.policyVersionId
      })
    ]);
    expect(explanations.listByTurn(latestTurn.id)).toEqual([
      expect.objectContaining({
        decisionKind: 'narrative_influence',
        stateIds: [relationshipStateId],
        visibility: 'owner_audit',
        outcomeEventId: latestTurn.gmResponseEventId
      })
    ]);
  });

  it('recovers pending narrative influence explanations after a restart when the turn already has a gm response event', async () => {
    const dataDir = await createTempDir();
    const dataFile = path.join(dataDir, 'codex-dm.sqlite');
    const db = createDatabase(dataFile);
    runMigrations(db);
    const database = gameDatabaseOn(db);
    const drizzle = drizzleDatabaseOn(db);

    const campaigns = new SqliteCampaignRepository(database);
    const sessions = new SqliteSessionRepository(database);
    const turns = new DrizzleTurnRepository(drizzle);
    const eventLog = new DrizzleEventLogRepository(drizzle);
    const explanations = new DrizzleExplanationRepository(drizzle);
    const pendingNarrativeInfluences = new SqlitePendingNarrativeInfluenceRepository(database);

    campaigns.ensure({
      id: 'default-campaign',
      name: 'Local Campaign',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0',
      locale: 'en',
      activePolicyVersion: 1
    });
    await fs.mkdir(path.join(dataDir, 'campaigns', 'default-campaign', 'policy'), {
      recursive: true
    });
    await fs.writeFile(
      path.join(dataDir, 'campaigns', 'default-campaign', 'policy', 'policy.v1.yaml'),
      buildDefaultCampaignPolicyFileContents({
        locale: 'en',
        version: 1
      }),
      'utf8'
    );
    sessions.ensure({
      id: 'default-campaign-session',
      campaignId: 'default-campaign',
      title: 'Current Session'
    });

    const turn = turns.start({
      sessionId: 'default-campaign-session',
      policyVersionId: 1
    });

    const playerInputEventId = eventLog.append(
      'default-campaign-session',
      'player_input',
      { text: 'Follow the omen.' },
      'public',
      {
        turnId: turn.id,
        policyVersionId: turn.policyVersionId
      }
    );
    const gmResponseEventId = eventLog.append(
      'default-campaign-session',
      'gm_response',
      { text: 'The omen points onward.' },
      'public',
      {
        turnId: turn.id,
        policyVersionId: turn.policyVersionId
      }
    );

    turns.complete({
      id: turn.id,
      playerInputEventId,
      gmResponseEventId
    });

    pendingNarrativeInfluences.enqueue({
      explanationRef: 'exp-recovered',
      turnId: turn.id,
      policyVersionId: turn.policyVersionId,
      stateIds: ['state-1'],
      visibility: 'public',
      summary: 'The omen redirects the party.'
    });

    const session = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      { ...testAppPaths, agentRuntime: createScriptedAgentRuntime().runtime }
    );

    const recoveredEntry = expect.objectContaining({
      decisionKind: 'narrative_influence',
      stateIds: ['state-1'],
      visibility: 'owner_audit'
    });

    expect(session.getAudit()).toEqual(expect.arrayContaining([recoveredEntry]));
    expect(session.explainTurn('latest')).toEqual(
      expect.objectContaining({ turnId: turn.id, explanations: [recoveredEntry] })
    );

    expect(explanations.listByTurn(turn.id)).toEqual([
      expect.objectContaining({
        decisionKind: 'narrative_influence',
        stateIds: ['state-1'],
        visibility: 'owner_audit',
        outcomeEventId: gmResponseEventId
      })
    ]);
  });

  it('returns a dossier with no explanations when a turn has none', async () => {
    const dataDir = await createTempDir();
    const session = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      { ...testAppPaths, agentRuntime: createScriptedAgentRuntime({ respond: () => 'ok' }).runtime }
    );

    await session.runGmTurn('Look around carefully.');

    expect(session.explainTurn('latest')).toEqual({
      turnId: expect.any(String),
      sequence: 1,
      policyVersionId: 1,
      currentActivePolicyVersion: 1,
      playerInputEventId: expect.any(Number),
      gmResponseEventId: expect.any(Number),
      explanations: []
    });
  });

  it('explains a turn of this session by id but not a turn of another session', async () => {
    const dataDir = await createTempDir();
    const firstSession = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        ...testAppPaths,
        campaignId: 'campaign-a',
        agentRuntime: createScriptedAgentRuntime({ respond: () => 'A' }).runtime
      }
    );
    const secondSession = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        ...testAppPaths,
        campaignId: 'campaign-b',
        agentRuntime: createScriptedAgentRuntime({ respond: () => 'B' }).runtime
      }
    );

    await firstSession.runGmTurn('Scout ahead.');

    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    const turns = new DrizzleTurnRepository(drizzleDatabaseOn(db));
    const foreignTurn = turns.getLatestForSession(firstSession.session.id);

    if (!foreignTurn) {
      throw new Error('Expected a recorded turn');
    }

    expect(firstSession.explainTurn(foreignTurn.id)).toEqual(
      expect.objectContaining({ turnId: foreignTurn.id, explanations: [] })
    );
    expect(secondSession.explainTurn(foreignTurn.id)).toBeNull();
    expect(secondSession.explainTurn('latest')).toBeNull();
  });
});
