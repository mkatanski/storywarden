import { afterEach, describe, it } from 'vitest';
import { createToolRegistry } from '@storywarden/core/mcp';
import { expect } from '@storywarden/shared/testing';
import { CombatTools } from '../../presenters/mcp/combat.tools';
import { closeCombat, openCombat } from '../../testing/combat-fixture';

afterEach(closeCombat);

/**
 * The combat tools of the fixture's session, as the MCP server serves them, with an encounter in
 * which Nim's `main` slot is open. The MCP SDK runs pipelined tool calls concurrently, so these
 * specs start two calls before awaiting either.
 */
async function openEncounter() {
  const combat = await openCombat();
  const registry = createToolRegistry([combat.moduleRef.get(CombatTools)], {
    turnContextAvailable: true
  }).forSession(combat.session);

  await registry.execute('start_combat', {
    encounterId: 'enc_1',
    counterKey: 'round',
    combatants: [
      { combatantId: 'pc_1', displayName: 'Nim', subject: { kind: 'character', id: 'pc_1' } }
    ],
    initiativeOrder: [{ combatantId: 'pc_1', rank: 1 }],
    activeCombatantId: 'pc_1'
  });

  return { ...combat, registry };
}

describe('concurrent combat tool calls', () => {
  it('cannot both consume one open slot', async () => {
    const { registry, progression, combatState, sessionId } = await openEncounter();
    const consume = () =>
      registry.execute('consume_action_slot', {
        encounterId: 'enc_1',
        combatantId: 'pc_1',
        slotKey: 'main'
      });

    const [first, second] = await Promise.allSettled([consume(), consume()]);

    expect(first.status).toBe('fulfilled');
    expect(second).toMatchObject({
      status: 'rejected',
      reason: expect.objectContaining({ message: 'Slot is not open: main' })
    });
    expect(
      progression
        .listBySession(sessionId)
        .filter((record) => record.kind === 'action_slot_consumed')
    ).toHaveLength(1);
    expect(combatState.listCombatantSlots('enc_1', 'pc_1')).toContainEqual({
      slotKey: 'main',
      state: 'consumed'
    });
  });

  it('keep both changes to one roster, numbered one after the other', async () => {
    const { registry, progression, combatState, sessionId } = await openEncounter();
    const recordsBefore = progression.listBySession(sessionId).length;
    const addCombatant = (combatantId: string) =>
      registry.execute('add_combatant', {
        encounterId: 'enc_1',
        combatantId,
        displayName: combatantId,
        subject: { kind: 'encounter_entity', id: combatantId }
      });

    await Promise.all([addCombatant('wolf_1'), addCombatant('wolf_2')]);

    expect(
      combatState
        .listEncounterCombatants('enc_1')
        .map((combatant) => combatant.combatantId)
        .toSorted()
    ).toEqual(['pc_1', 'wolf_1', 'wolf_2']);
    expect(
      progression
        .listBySession(sessionId)
        .slice(recordsBefore)
        .map((record) => [record.sequence, record.kind])
    ).toEqual([
      [recordsBefore + 1, 'combatant_added'],
      [recordsBefore + 2, 'combatant_added']
    ]);
  });
});
