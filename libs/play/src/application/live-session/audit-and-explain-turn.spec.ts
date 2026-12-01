import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import * as z from 'zod';
import { expect } from '@storywarden/shared/testing';
import { parseGmInput } from '../../testing/gm-input';
import { createScriptedAgentRuntime, drizzleDatabaseOn } from '@storywarden/core/testing';
import { createLiveSession } from '../../testing/live-session';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import {
  buildDefaultCampaignPolicyFileContents,
  DrizzleCampaignRepository,
  DrizzleSessionRepository
} from '@storywarden/campaigns/testing';
import {
  DrizzleExplanationRepository,
  DrizzleTurnRepository,
  DrizzleEventLogRepository
} from '@storywarden/audit/testing';
import { storedDiceRoll, storedResolution } from '@storywarden/checks/testing';
import { DrizzlePendingNarrativeInfluenceRepository } from '@storywarden/narrative/testing';
import { cleanupTempDirs, createTempDir } from '../../testing/live-session-fixture';
import { testAppPaths } from '../../testing/app-paths';

afterEach(cleanupTempDirs);

/** A GM that answers every run with the player input. */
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
        STORYWARDEN_DATA_DIR: dataDir
      },
      { ...testAppPaths, agentRuntime: createEchoGm().runtime }
    );

    await expect(session.getAudit()).resolves.toEqual([]);
  });

  it('returns structured explanation entries from getAudit', async () => {
    const dataDir = await createTempDir();
    const session = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        STORYWARDEN_DATA_DIR: dataDir
      },
      { ...testAppPaths, agentRuntime: createEchoGm().runtime }
    );

    await session.runGmTurn('Open the sealed door.');

    const db = createDatabase(path.join(dataDir, 'storywarden.sqlite'));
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

    await expect(session.getAudit()).resolves.toEqual([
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
        STORYWARDEN_DATA_DIR: dataDir
      },
      { ...testAppPaths, agentRuntime: createEchoGm().runtime }
    );

    await session.runGmTurn('Open the sealed door.');
    await session.policy.set('judgment.failForward', 'strong');

    const db = createDatabase(path.join(dataDir, 'storywarden.sqlite'));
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

    const audit = await session.getAudit();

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
        STORYWARDEN_DATA_DIR: dataDir
      },
      { ...testAppPaths, agentRuntime: createEchoGm().runtime }
    );
    const db = createDatabase(path.join(dataDir, 'storywarden.sqlite'));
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
      eventLog.append(
        session.session.id,
        'public_noise',
        { index },
        { visibility: 'public', turn: undefined }
      );
    }

    await expect(session.getAudit()).resolves.toEqual([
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
        STORYWARDEN_DATA_DIR: dataDir
      },
      { ...testAppPaths, agentRuntime: createScriptedAgentRuntime({ respond: () => 'ok' }).runtime }
    );

    await session.runGmTurn('Inspect the archway.');
    await session.policy.set('judgment.failForward', 'strong');
    await session.policy.activate(2);

    const db = createDatabase(path.join(dataDir, 'storywarden.sqlite'));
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

    await expect(session.explainTurn('latest')).resolves.toEqual(
      expect.objectContaining({
        turnId: latestTurn.id,
        policyVersionId: latestTurn.policyVersionId,
        currentActivePolicyVersion: 2,
        audit: [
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
    scripted.queueRuns(async ({ callTool }) => {
      // The session's own tools, in process: they attribute tool events to the GM turn in progress.
      await callTool('register_narrative_ref', {
        refKind: 'npc',
        refId: 'seer',
        displayName: 'The Seer'
      });
      await callTool('register_narrative_ref', {
        refKind: 'npc',
        refId: 'oracle',
        displayName: 'The Oracle'
      });

      const relationship = z.looseObject({ id: z.string() }).parse(
        await callTool('upsert_relationship_state', {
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

      await callTool('record_narrative_influence', {
        stateIds: [relationship.id],
        summary: 'The omen redirects the party toward the sanctum.'
      });

      return 'Narrative influence recorded';
    });
    const session = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        STORYWARDEN_DATA_DIR: dataDir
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

    await expect(session.getAudit()).resolves.toEqual(expect.arrayContaining([influenceEntry]));
    // The turn's audit also lists the hidden ref registrations no explanation covers, newest first.
    await expect(session.explainTurn('latest')).resolves.toEqual(
      expect.objectContaining({
        audit: [
          influenceEntry,
          expect.objectContaining({
            kind: 'narrative_ref_registered',
            payload: expect.objectContaining({ refId: 'oracle' })
          }),
          expect.objectContaining({
            kind: 'narrative_ref_registered',
            payload: expect.objectContaining({ refId: 'seer' })
          })
        ]
      })
    );

    const db = createDatabase(path.join(dataDir, 'storywarden.sqlite'));
    runMigrations(db);
    const database = drizzleDatabaseOn(db);
    const turns = new DrizzleTurnRepository(database);
    const explanations = new DrizzleExplanationRepository(database);
    const latestTurn = turns.getLatestForSession(session.session.id);

    if (!latestTurn) {
      throw new Error('Expected a recorded turn');
    }

    // The tools read the turn from the session, not from the model input.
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

  it('recovers pending narrative influence explanations after a restart when the turn failed after its gm response event', async () => {
    const dataDir = await createTempDir();
    const dataFile = path.join(dataDir, 'storywarden.sqlite');
    const db = createDatabase(dataFile);
    runMigrations(db);
    const drizzle = drizzleDatabaseOn(db);

    const campaigns = new DrizzleCampaignRepository(drizzle);
    const sessions = new DrizzleSessionRepository(drizzle);
    const turns = new DrizzleTurnRepository(drizzle);
    const eventLog = new DrizzleEventLogRepository(drizzle);
    const explanations = new DrizzleExplanationRepository(drizzle);
    const pendingNarrativeInfluences = new DrizzlePendingNarrativeInfluenceRepository(drizzle);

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
      { visibility: 'public', turn: { turnId: turn.id, policyVersionId: turn.policyVersionId } }
    );
    const gmResponseEventId = eventLog.append(
      'default-campaign-session',
      'gm_response',
      { text: 'The omen points onward.' },
      { visibility: 'public', turn: { turnId: turn.id, policyVersionId: turn.policyVersionId } }
    );

    // A completion finalizes the influences before it completes the turn, so only a turn that
    // failed after its response keeps them for the drain.
    turns.fail({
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
        STORYWARDEN_DATA_DIR: dataDir
      },
      { ...testAppPaths, agentRuntime: createScriptedAgentRuntime().runtime }
    );

    const recoveredEntry = expect.objectContaining({
      decisionKind: 'narrative_influence',
      stateIds: ['state-1'],
      visibility: 'owner_audit'
    });

    await expect(session.getAudit()).resolves.toEqual(expect.arrayContaining([recoveredEntry]));
    await expect(session.explainTurn('latest')).resolves.toEqual(
      expect.objectContaining({ turnId: turn.id, audit: [recoveredEntry] })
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

  it('shows a turn the GM was still running when its process stopped as abandoned in getAudit and explainTurn', async () => {
    const dataDir = await createTempDir();
    const env = { OPENAI_API_KEY: 'test-key', STORYWARDEN_DATA_DIR: dataDir };
    const stalled = createScriptedAgentRuntime();
    let markRunning: () => void = () => undefined;
    const running = new Promise<void>((resolve) => {
      markRunning = resolve;
    });
    stalled.queueRuns(() => {
      markRunning();
      // The process stops while the GM runs, so the run never answers.
      return new Promise<string>(() => undefined);
    });
    const stopped = await createLiveSession(env, {
      ...testAppPaths,
      agentRuntime: stalled.runtime
    });
    void stopped.runGmTurn('I open the vault.');
    await running;

    // The TUI starts again, and its new process opens the session.
    const restarted = await createLiveSession(env, {
      ...testAppPaths,
      agentRuntime: createEchoGm().runtime
    });
    const abandoned = expect.objectContaining({
      kind: 'turn_abandoned',
      payload: {
        sequence: 1,
        message: expect.stringContaining('stopped before the turn was completed')
      },
      visibility: 'owner_audit'
    });

    await expect(restarted.getAudit()).resolves.toEqual([abandoned]);
    await expect(restarted.explainTurn('latest')).resolves.toEqual({
      turnId: expect.any(String),
      sequence: 1,
      policyVersionId: 1,
      currentActivePolicyVersion: 1,
      playerInputEventId: expect.any(Number),
      gmResponseEventId: null,
      audit: [abandoned]
    });
    await expect(restarted.runGmTurn('I open the vault again.')).resolves.toEqual({
      text: 'Narrated: I open the vault again.'
    });
  });

  it('lists a hidden check the GM rolled during the turn in the turn explanation', async () => {
    const dataDir = await createTempDir();
    let hiddenCheck: unknown;
    const scripted = createScriptedAgentRuntime();
    scripted.queueRuns(async ({ callTool }) => {
      hiddenCheck = await callTool('resolve_check', {
        profileId: 'stealth',
        actorSubject: { kind: 'character', id: 'pc-1' },
        actor: { source: 'hidden_roll' },
        target: { kind: 'dc', value: 12, visibility: 'hidden' }
      });

      return 'Nothing stirs.';
    });
    const session = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        STORYWARDEN_DATA_DIR: dataDir
      },
      { ...testAppPaths, agentRuntime: scripted.runtime }
    );
    const db = createDatabase(path.join(dataDir, 'storywarden.sqlite'));
    runMigrations(db);
    db.prepare(
      `INSERT INTO runtime_characters (
         id, campaign_id, system_module_id, system_module_version, kind, sheet_version,
         module_sheet_json, derived_cache_json
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      'pc-1',
      'default-campaign',
      'example-fantasy',
      '0.2.0',
      'player',
      1,
      '{}',
      JSON.stringify({ checks: { stealth: { total: 5 } } })
    );

    await session.runGmTurn('I sneak past the sentry.');

    const turn = new DrizzleTurnRepository(drizzleDatabaseOn(db)).getLatestForSession(
      session.session.id
    );

    // No explanation covers the roll, so the dossier lists the hidden event itself, as /audit does.
    await expect(session.explainTurn('latest')).resolves.toEqual(
      expect.objectContaining({
        turnId: turn?.id,
        audit: [
          expect.objectContaining({
            kind: 'resolution_resolved',
            payload: storedResolution(hiddenCheck),
            visibility: 'gm_hidden',
            turnId: turn?.id
          })
        ]
      })
    );
    db.close();
  });

  it('lists every roll of a turn in getAudit and explainTurn, public or hidden, but no other public event', async () => {
    const dataDir = await createTempDir();
    const rolls: unknown[] = [];
    const scripted = createScriptedAgentRuntime();
    scripted.queueRuns(async ({ callTool }) => {
      rolls.push(
        await callTool('resolve_check', {
          profileId: 'stealth',
          actorSubject: { kind: 'character', id: 'pc-1' },
          actor: { source: 'rolled' },
          target: { kind: 'dc', value: 12, visibility: 'public' }
        }),
        await callTool('resolve_check', {
          profileId: 'stealth',
          actorSubject: { kind: 'character', id: 'pc-1' },
          actor: { source: 'hidden_roll' },
          target: { kind: 'dc', value: 12, visibility: 'public' }
        }),
        await callTool('roll_dice', { notation: '1d8+3' })
      );
      // A public change that is not a roll stays out of the owner's views.
      await callTool('update_scene_state', { title: 'The Sentry Post' });

      return 'You slip past, and your blade finds the sentry.';
    });
    const session = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        STORYWARDEN_DATA_DIR: dataDir
      },
      { ...testAppPaths, agentRuntime: scripted.runtime }
    );
    const db = createDatabase(path.join(dataDir, 'storywarden.sqlite'));
    runMigrations(db);
    db.prepare(
      `INSERT INTO runtime_characters (
         id, campaign_id, system_module_id, system_module_version, kind, sheet_version,
         module_sheet_json, derived_cache_json
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      'pc-1',
      'default-campaign',
      'example-fantasy',
      '0.2.0',
      'player',
      1,
      '{}',
      JSON.stringify({ checks: { stealth: { total: 5 } } })
    );

    await session.runGmTurn('I sneak past the sentry and strike.');

    const turnId = new DrizzleTurnRepository(drizzleDatabaseOn(db)).getLatestForSession(
      session.session.id
    )?.id;
    const [publicCheck, hiddenCheck, freeRoll] = rolls;
    // Newest first, each roll as the GM got it, with its seed, and with the version of the
    // algorithm that rolled it, its turn and its own visibility.
    const rollEntries = [
      { kind: 'dice_rolled', payload: storedDiceRoll(freeRoll), visibility: 'owner_audit', turnId },
      {
        kind: 'resolution_resolved',
        payload: storedResolution(hiddenCheck),
        visibility: 'gm_hidden',
        turnId
      },
      {
        kind: 'resolution_resolved',
        payload: storedResolution(publicCheck),
        visibility: 'public',
        turnId
      }
    ].map((entry) => expect.objectContaining(entry));

    expect(rolls).toEqual([
      expect.objectContaining({ rolls: [expect.objectContaining({ seed: expect.any(Number) })] }),
      expect.objectContaining({ rolls: [expect.objectContaining({ seed: expect.any(Number) })] }),
      expect.objectContaining({ notation: '1d8+3', seed: expect.any(Number) })
    ]);
    expect(session.listEvents().map((event) => event.kind)).toContain('scene_updated');
    await expect(session.getAudit()).resolves.toEqual(rollEntries);
    await expect(session.explainTurn('latest')).resolves.toEqual(
      expect.objectContaining({ turnId, audit: rollEntries })
    );
    db.close();
  });

  it('returns a dossier with an empty audit when a turn has no hidden mechanics', async () => {
    const dataDir = await createTempDir();
    const session = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        STORYWARDEN_DATA_DIR: dataDir
      },
      { ...testAppPaths, agentRuntime: createScriptedAgentRuntime({ respond: () => 'ok' }).runtime }
    );

    await session.runGmTurn('Look around carefully.');

    await expect(session.explainTurn('latest')).resolves.toEqual({
      turnId: expect.any(String),
      sequence: 1,
      policyVersionId: 1,
      currentActivePolicyVersion: 1,
      playerInputEventId: expect.any(Number),
      gmResponseEventId: expect.any(Number),
      audit: []
    });
  });

  it('explains a turn of this session by id but not a turn of another session', async () => {
    const dataDir = await createTempDir();
    const firstSession = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        STORYWARDEN_DATA_DIR: dataDir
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
        STORYWARDEN_DATA_DIR: dataDir
      },
      {
        ...testAppPaths,
        campaignId: 'campaign-b',
        agentRuntime: createScriptedAgentRuntime({ respond: () => 'B' }).runtime
      }
    );

    await firstSession.runGmTurn('Scout ahead.');

    const db = createDatabase(path.join(dataDir, 'storywarden.sqlite'));
    runMigrations(db);
    const turns = new DrizzleTurnRepository(drizzleDatabaseOn(db));
    const foreignTurn = turns.getLatestForSession(firstSession.session.id);

    if (!foreignTurn) {
      throw new Error('Expected a recorded turn');
    }

    await expect(firstSession.explainTurn(foreignTurn.id)).resolves.toEqual(
      expect.objectContaining({ turnId: foreignTurn.id, audit: [] })
    );
    await expect(secondSession.explainTurn(foreignTurn.id)).resolves.toBeNull();
    await expect(secondSession.explainTurn('latest')).resolves.toBeNull();
  });
});
