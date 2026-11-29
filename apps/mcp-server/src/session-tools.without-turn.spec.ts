import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import {
  DrizzleCampaignRepository,
  DrizzlePolicyVersionRepository,
  DrizzleSessionRepository
} from '@storywarden/campaigns/testing';
import { createScriptedAgentRuntime, drizzleDatabaseOn } from '@storywarden/core/testing';
import { createLiveSession, testAppPaths } from '@storywarden/play/testing';
import { cleanupTempDirs, createTempDir } from './testing/session-fixture';
import { REPO_SYSTEMS_ROOT } from '@storywarden/game-systems/testing';
import { closeToolRegistries, openToolRegistry } from './testing/tool-registries';

afterEach(closeToolRegistries);
afterEach(cleanupTempDirs);

/**
 * The process serves its session without a turn, until it serves sessions an external GM drives:
 * its tools run, their events carry no turn, and the tool that needs one is not listed.
 */
/**
 * A live session of the default campaign with the apprentice scout, and the registry the server
 * serves for that session.
 */
async function openScoutSession() {
  const dataDir = await createTempDir();
  const session = await createLiveSession(
    { CODEX_DM_DATA_DIR: dataDir },
    { ...testAppPaths, agentRuntime: createScriptedAgentRuntime().runtime }
  );
  const { characterId } = await session.characters.importTemplate('apprentice-scout');
  const registry = await openToolRegistry({
    campaignId: session.campaign.id,
    dataFile: path.join(dataDir, 'codex-dm.sqlite'),
    systemsRoot: REPO_SYSTEMS_ROOT,
    systemId: 'example-fantasy',
    systemVersion: '0.2.0',
    sessionId: session.session.id
  });

  return { session, characterId, registry };
}

describe('SessionTools without a turn', () => {
  it('runs deterministic tools and logs their events without a turn', async () => {
    const { session, characterId, registry } = await openScoutSession();

    const spent = await registry.execute('spend_resource', {
      characterId,
      resourceId: 'stamina',
      amount: 1,
      reasonCode: 'ability_used'
    });

    expect(spent).toMatchObject({
      subject: { kind: 'character', id: characterId },
      resourceId: 'stamina',
      after: { currentValue: 5, maxValue: 6 },
      visibility: 'public'
    });
    expect(
      session
        .listEvents(100)
        .filter((event) => event.kind === 'resource_state_changed')
        .map((event) => ({ turnId: event.turnId, policyVersionId: event.policyVersionId }))
    ).toEqual([{ turnId: null, policyVersionId: null }]);
  });

  it('refuses a combat change, which needs a turn, and saves nothing', async () => {
    const { session, characterId, registry } = await openScoutSession();
    const eventsBefore = session.listEvents(100);

    await expect(
      registry.execute('start_combat', {
        encounterId: 'enc_1',
        counterKey: 'round',
        combatants: [
          {
            combatantId: characterId,
            displayName: 'Tamsin',
            subject: { kind: 'character', id: characterId },
            sideKey: 'party'
          }
        ],
        initiativeOrder: [{ combatantId: characterId, rank: 1, score: 14 }],
        activeCombatantId: characterId
      })
    ).rejects.toThrow('Cadence mutations require active turn metadata');
    await expect(registry.execute('get_cadence_state', {})).resolves.toMatchObject({
      activeEncounter: null
    });
    expect(session.listEvents(100)).toEqual(eventsBefore);
  });

  it("routes narrative tools through the session's tools", async () => {
    const dataDir = await createTempDir();
    const dataFile = path.join(dataDir, 'codex-dm.sqlite');
    const db = createDatabase(dataFile);
    runMigrations(db);
    const drizzle = drizzleDatabaseOn(db);

    const campaigns = new DrizzleCampaignRepository(drizzle);
    const sessions = new DrizzleSessionRepository(drizzle);
    const policyVersions = new DrizzlePolicyVersionRepository(drizzle);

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

    const registry = await openToolRegistry({
      campaignId,
      dataFile,
      systemsRoot: REPO_SYSTEMS_ROOT,
      systemId: 'example-fantasy',
      systemVersion: '0.2.0',
      sessionId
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
    });

    expect(
      db
        .prepare(
          `SELECT kind, visibility, turn_id AS turnId
           FROM event_log
           WHERE session_id = ?
             AND kind IN ('narrative_ref_registered', 'relationship_state_changed')
           ORDER BY id ASC`
        )
        .all(sessionId)
    ).toEqual([
      { kind: 'narrative_ref_registered', visibility: 'owner_audit', turnId: null },
      { kind: 'narrative_ref_registered', visibility: 'owner_audit', turnId: null },
      { kind: 'relationship_state_changed', visibility: 'public', turnId: null }
    ]);
  });

  it('omits record_narrative_influence, which needs a turn', async () => {
    const dataDir = await createTempDir();
    const session = await createLiveSession(
      { CODEX_DM_DATA_DIR: dataDir },
      { ...testAppPaths, agentRuntime: createScriptedAgentRuntime().runtime }
    );

    const registry = await openToolRegistry({
      campaignId: 'default-campaign',
      dataFile: path.join(dataDir, 'codex-dm.sqlite'),
      systemsRoot: REPO_SYSTEMS_ROOT,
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
