import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import { expect } from '../../support/expect.js';
import { createLiveSession } from '../../../src/app/bootstrap.js';
import { createDatabase, runMigrations } from '../../../src/db/database.js';
import { buildDefaultCampaignPolicyFileContents } from '../../../src/policy/default-policy.js';
import { createCampaignRepository } from '../../../src/db/repositories/campaign-repository.js';
import { createExplanationRepository } from '../../../src/db/repositories/explanation-repository.js';
import { createPendingNarrativeInfluenceRepository } from '../../../src/db/repositories/pending-narrative-influence-repository.js';
import { createSessionRepository } from '../../../src/db/repositories/session-repository.js';
import { createTurnRepository } from '../../../src/db/repositories/turn-repository.js';
import { createEventLog } from '../../../src/memory/event-log.js';
import { createPersistentToolRegistry } from '../../../src/engine/persistent-tool-registry.js';
import { promiseTry } from '../../../src/core/promise-try.js';
import { cleanupTempDirs, createTempDir } from './support.js';

afterEach(cleanupTempDirs);

describe('createLiveSession', () => {
  it('returns a clear empty message for /audit when no hidden mechanics exist', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: (input) => promiseTry(() => `Narrated: ${input}`)
      }
    );

    await expect(session.handleInput('/audit')).resolves.toEqual({
      output: 'Audit: no hidden mechanics recorded yet.'
    });
  });

  it('returns structured explanation envelopes for /audit', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: (input) => promiseTry(() => `Narrated: ${input}`)
      }
    );

    await session.handleInput('Open the sealed door.');

    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    const turns = createTurnRepository(db);
    const explanations = createExplanationRepository(db);
    const latestTurn = turns.getLatestForSession(session.sessionId);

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

    const result = await session.handleInput('/audit');

    expect(result.output).toContain('"decisionKind": "hidden_dc"');
    expect(result.output).toContain('"stateIds": [');
    expect(result.output).toContain(`"turnId": "${latestTurn.id}"`);
  });

  it('shows owner-audit events without an explanation alongside structured explanations in /audit', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: (input) => promiseTry(() => `Narrated: ${input}`)
      }
    );

    await session.handleInput('Open the sealed door.');
    await session.handleInput('/policy set judgment.failForward strong');

    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    const turns = createTurnRepository(db);
    const explanations = createExplanationRepository(db);
    const latestTurn = turns.getLatestForSession(session.sessionId);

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

    const result = await session.handleInput('/audit');

    expect(result.output).toContain('"decisionKind": "hidden_dc"');
    expect(result.output).toContain('"stateIds": [');
    expect(result.output).toContain('"kind": "policy_change"');
    expect(result.output).toContain('"changeKind": "version_created"');
  });

  it('keeps older hidden audit entries visible after more than 20 public events', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: (input) => promiseTry(() => `Narrated: ${input}`)
      }
    );
    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    const turns = createTurnRepository(db);
    const explanations = createExplanationRepository(db);
    const eventLog = createEventLog(db);

    await session.handleInput('Inspect the hidden chamber.');

    const latestTurn = turns.getLatestForSession(session.sessionId);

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
      eventLog.append(session.sessionId, 'public_noise', { index });
    }

    const result = await session.handleInput('/audit');

    expect(result.output).toContain('"decisionKind": "hidden_dc"');
    expect(result.output).toContain('"stateIds": [');
    expect(result.output).toContain(`"turnId": "${latestTurn.id}"`);
  });

  it('explains the latest turn against the captured policy version after activation moves on', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: () => Promise.resolve('ok')
      }
    );

    await session.handleInput('Inspect the archway.');
    await session.handleInput('/policy set judgment.failForward strong');
    await session.handleInput('/policy activate 2');

    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    const turns = createTurnRepository(db);
    const explanations = createExplanationRepository(db);
    const latestTurn = turns.getLatestForSession(session.sessionId);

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

    const result = await session.handleInput('/explain-turn latest');

    expect(result.output).toContain(`"policyVersionId": ${latestTurn.policyVersionId}`);
    expect(result.output).toContain('"currentActivePolicyVersion": 2');
    expect(result.output).toContain('"decisionKind": "passive_notice"');
    expect(result.output).toContain('"stateIds": [');
  });

  it('keeps public narrative influence explanations visible in /audit and /explain-turn', async () => {
    const dataDir = await createTempDir();
    const turnContextFile = path.join(dataDir, 'turn-context.json');
    let sessionId = '';
    let relationshipStateId = '';
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: async (_input, context) => {
          await fs.writeFile(
            turnContextFile,
            JSON.stringify({
              turnId: context.turnId,
              policyVersionId: context.policyVersionId
            }),
            'utf8'
          );

          const registry = createPersistentToolRegistry({
            campaignId: 'default-campaign',
            dataFile: path.join(dataDir, 'codex-dm.sqlite'),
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
          })) as {
            id: string;
          };
          relationshipStateId = relationship.id;

          await registry.execute('record_narrative_influence', {
            stateIds: [relationship.id],
            summary: 'The omen redirects the party toward the sanctum.'
          });

          return 'Narrative influence recorded';
        }
      }
    );
    sessionId = session.sessionId;

    await expect(session.handleInput('Follow the omen.')).resolves.toEqual({
      output: 'Narrative influence recorded'
    });

    const auditResult = await session.handleInput('/audit');
    expect(auditResult.output).toContain('"decisionKind": "narrative_influence"');
    expect(auditResult.output).toContain('"stateIds": [');
    expect(auditResult.output).toContain('"visibility": "owner_audit"');

    const explainResult = await session.handleInput('/explain-turn latest');
    expect(explainResult.output).toContain('"decisionKind": "narrative_influence"');
    expect(explainResult.output).toContain('"stateIds": [');
    expect(explainResult.output).toContain('"visibility": "owner_audit"');

    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    const turns = createTurnRepository(db);
    const explanations = createExplanationRepository(db);
    const latestTurn = turns.getLatestForSession(session.sessionId);

    if (!latestTurn) {
      throw new Error('Expected a recorded turn');
    }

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

    const campaigns = createCampaignRepository(db);
    const sessions = createSessionRepository(db);
    const turns = createTurnRepository(db);
    const eventLog = createEventLog(db);
    const explanations = createExplanationRepository(db);
    const pendingNarrativeInfluences = createPendingNarrativeInfluenceRepository(db);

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

    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: () => Promise.resolve('unused')
      }
    );

    const auditResult = await session.handleInput('/audit');
    expect(auditResult.output).toContain('"decisionKind": "narrative_influence"');
    expect(auditResult.output).toContain('"stateIds": [');
    expect(auditResult.output).toContain('"visibility": "owner_audit"');

    const explainResult = await session.handleInput('/explain-turn latest');
    expect(explainResult.output).toContain('"decisionKind": "narrative_influence"');
    expect(explainResult.output).toContain('"stateIds": [');
    expect(explainResult.output).toContain('"visibility": "owner_audit"');

    expect(explanations.listByTurn(turn.id)).toEqual([
      expect.objectContaining({
        decisionKind: 'narrative_influence',
        stateIds: ['state-1'],
        visibility: 'owner_audit',
        outcomeEventId: gmResponseEventId
      })
    ]);
  });

  it('returns the explicit empty explanation message when a turn has no explanations', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: () => Promise.resolve('ok')
      }
    );

    await session.handleInput('Look around carefully.');

    const result = await session.handleInput('/explain-turn latest');

    expect(result.output).toContain('"explanations": []');
    expect(result.output).toContain(
      '"message": "No hidden or policy-relevant decisions recorded for this turn."'
    );
  });

  it('does not allow /explain-turn to read another session by turn id', async () => {
    const dataDir = await createTempDir();
    const firstSession = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        campaignId: 'campaign-a',
        runNarration: () => Promise.resolve('A')
      }
    );
    const secondSession = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        campaignId: 'campaign-b',
        runNarration: () => Promise.resolve('B')
      }
    );

    await firstSession.handleInput('Scout ahead.');

    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    const turns = createTurnRepository(db);
    const foreignTurn = turns.getLatestForSession(firstSession.sessionId);

    if (!foreignTurn) {
      throw new Error('Expected a recorded turn');
    }

    await expect(secondSession.handleInput(`/explain-turn ${foreignTurn.id}`)).resolves.toEqual({
      output: 'Explain turn: no recorded turn found.'
    });
  });
});
