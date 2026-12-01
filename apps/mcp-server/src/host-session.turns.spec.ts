import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import { z } from 'zod';
import { defined, expect } from '@storywarden/shared/testing';
import { createScriptedAgentRuntime } from '@storywarden/core/testing';
import { REPO_SYSTEMS_ROOT } from '@storywarden/game-systems/testing';
import { createLiveSession, testAppPaths } from '@storywarden/play/testing';
import { cleanupTempDirs, createTempDir } from './testing/session-fixture';
import { closeToolRegistries, openSessionTools } from './testing/tool-registries';

afterEach(closeToolRegistries);
afterEach(cleanupTempDirs);

/**
 * The server opens sessions for the client's model as an external GM: a session tool that writes,
 * called outside a turn, opens an implicit turn first, so every change carries a turn, and the
 * tools that need one, the combat changes and `record_narrative_influence`, work. A TUI live session
 * on the same database seeds the campaign and reads back what the server wrote.
 */

/** A live session of the default campaign with the apprentice scout, and the server's tools for it. */
async function openScoutSession() {
  const dataDir = await createTempDir();
  const session = await createLiveSession(
    { STORYWARDEN_DATA_DIR: dataDir },
    { ...testAppPaths, agentRuntime: createScriptedAgentRuntime().runtime }
  );
  const { characterId } = await session.characters.importTemplate('apprentice-scout');
  const tools = await openSessionTools({
    campaignId: session.campaign.id,
    dataFile: path.join(dataDir, 'storywarden.sqlite'),
    systemsRoot: REPO_SYSTEMS_ROOT
  });

  return { session, characterId, tools };
}

/** The events the session logged after `since`, as their kind and turn. */
function eventsAfter(
  session: Awaited<ReturnType<typeof openScoutSession>>['session'],
  since: number
) {
  return session
    .listEvents(100)
    .slice(since)
    .map((event) => ({ kind: event.kind, turnId: event.turnId }));
}

describe('the session tools of a session the server opened', () => {
  it('run a write outside a turn in an implicit turn, which its events carry', async () => {
    const { session, characterId, tools } = await openScoutSession();
    const before = session.listEvents(100).length;

    await tools.execute('spend_resource', {
      subject: { kind: 'character', id: characterId },
      resourceId: 'stamina',
      amount: 1,
      reasonCode: 'ability_used'
    });

    const events = eventsAfter(session, before);
    const turnId = defined(events[0]?.turnId, 'implicit turn');
    expect(events).toEqual([
      { kind: 'implicit_turn_opened', turnId },
      { kind: 'resource_state_changed', turnId }
    ]);
  });

  it('run a combat change, which needs a turn', async () => {
    const { characterId, tools } = await openScoutSession();

    await tools.execute('start_combat', {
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
    });

    await expect(tools.execute('get_cadence_state', {})).resolves.toMatchObject({
      activeEncounter: { encounterId: 'enc_1' }
    });
  });

  it('list record_narrative_influence and record the influence in the implicit turn', async () => {
    const { tools } = await openScoutSession();
    for (const refId of ['seer', 'oracle']) {
      await tools.execute('register_narrative_ref', { refKind: 'npc', refId, displayName: refId });
    }
    const relationship = z.object({ id: z.string() }).parse(
      await tools.execute('upsert_relationship_state', {
        kind: 'trust',
        source: { kind: 'npc', id: 'seer' },
        target: { kind: 'npc', id: 'oracle' },
        summary: 'The seer trusts the oracle.'
      })
    );

    expect(tools.tools.map((tool) => tool.name)).toContain('record_narrative_influence');
    await expect(
      tools.execute('record_narrative_influence', {
        stateIds: [relationship.id],
        summary: 'The trust steers the party.'
      })
    ).resolves.toMatchObject({ turnId: expect.any(String) });
  });
});
