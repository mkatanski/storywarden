import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import { expect } from '../../support/expect.js';
import { createLiveSession } from '../../../src/app/bootstrap.js';
import { createDatabase, runMigrations } from '../../../src/db/database.js';
import { createCampaignRepository } from '../../../src/db/repositories/campaign-repository.js';
import { createEventLog } from '../../../src/memory/event-log.js';
import { createExplanationRepository } from '../../../src/db/repositories/explanation-repository.js';
import { createPolicyVersionRepository } from '../../../src/db/repositories/policy-version-repository.js';
import { createSessionRepository } from '../../../src/db/repositories/session-repository.js';
import { createTurnRepository } from '../../../src/db/repositories/turn-repository.js';
import { createPersistentToolRegistry } from '../../../src/engine/persistent-tool-registry.js';
import { cleanupTempDirs, createTempDir } from './support.js';

afterEach(cleanupTempDirs);

describe('createPersistentToolRegistry', () => {
  it('attributes runtime mutations using the session turn-context file', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: () => Promise.resolve('unused')
      }
    );

    const importResult = await session.handleInput('/character import apprentice-scout');
    const characterId = importResult.output.split(': ').at(-1);

    if (!characterId) {
      throw new Error('Expected import output to include a character id');
    }

    const turnContextFile = path.join(dataDir, 'turn-context.json');
    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    const turns = createTurnRepository(db);
    const turn = turns.start({
      sessionId: session.sessionId,
      policyVersionId: 1
    });

    await fs.writeFile(
      turnContextFile,
      JSON.stringify({
        turnId: turn.id,
        policyVersionId: 1
      }),
      'utf8'
    );

    const registry = createPersistentToolRegistry({
      campaignId: 'default-campaign',
      dataFile: path.join(dataDir, 'codex-dm.sqlite'),
      systemsRoot: path.join(process.cwd(), 'systems'),
      systemId: 'example-fantasy',
      systemVersion: '0.2.0',
      sessionId: session.sessionId,
      turnContextFile
    });

    await registry.execute('spend_resource', {
      characterId,
      resourceId: 'stamina',
      amount: 1,
      reasonCode: 'ability_used'
    });

    const runtimeEvent = db
      .prepare(
        `SELECT turn_id AS turnId, policy_version_id AS policyVersionId
         FROM event_log
         WHERE session_id = ?
           AND kind = 'resource_state_changed'
         ORDER BY id DESC
         LIMIT 1`
      )
      .get(session.sessionId);

    expect(runtimeEvent).toEqual({
      turnId: turn.id,
      policyVersionId: 1
    });
  });

  it('allows deterministic tool use with an empty turn-context file', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: () => Promise.resolve('unused')
      }
    );

    const importResult = await session.handleInput('/character import apprentice-scout');
    const characterId = importResult.output.split(': ').at(-1);

    if (!characterId) {
      throw new Error('Expected import output to include a character id');
    }

    const turnContextFile = path.join(dataDir, 'turn-context.json');
    await fs.writeFile(turnContextFile, JSON.stringify({}), 'utf8');

    const registry = createPersistentToolRegistry({
      campaignId: 'default-campaign',
      dataFile: path.join(dataDir, 'codex-dm.sqlite'),
      systemsRoot: path.join(process.cwd(), 'systems'),
      systemId: 'example-fantasy',
      systemVersion: '0.2.0',
      sessionId: session.sessionId,
      turnContextFile
    });

    await expect(
      registry.execute('spend_resource', {
        characterId,
        resourceId: 'stamina',
        amount: 1,
        reasonCode: 'ability_used'
      })
    ).resolves.toMatchObject({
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
      .get(session.sessionId);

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
      {
        runNarration: () => Promise.resolve('unused')
      }
    );

    const registry = createPersistentToolRegistry({
      campaignId: 'default-campaign',
      dataFile: path.join(dataDir, 'codex-dm.sqlite'),
      systemsRoot: path.join(process.cwd(), 'systems'),
      systemId: 'example-fantasy',
      systemVersion: '0.2.0',
      sessionId: session.sessionId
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
