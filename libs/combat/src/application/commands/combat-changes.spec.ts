import { afterEach, describe, it } from 'vitest';
import { TurnRepository } from '@storywarden/audit';
import type { SessionContext, TurnMetadata } from '@storywarden/shared/domain';
import { defined, expect } from '@storywarden/shared/testing';
import type { CombatCommand } from '../../domain/combat.types';
import { CombatEndedEvent } from '../../domain/events/combat-ended.event';
import { CombatStartedEvent } from '../../domain/events/combat-started.event';
import { closeCombat, openCombat } from '../../testing/combat-fixture';

afterEach(closeCombat);

type CombatFixture = Awaited<ReturnType<typeof openCombat>>;

const startCombat: CombatCommand = {
  kind: 'start_combat',
  encounterId: 'enc_1',
  counterKey: 'round',
  combatants: [
    { combatantId: 'pc_1', displayName: 'Nim', subject: { kind: 'character', id: 'pc_1' } }
  ],
  initiativeOrder: [{ combatantId: 'pc_1', rank: 1 }],
  activeCombatantId: 'pc_1'
};

/** `session` whose turn is read through a getter that counts its reads. */
function countingTurnReads(session: SessionContext) {
  const reads = { count: 0 };
  const turn: TurnMetadata | undefined = session.turn;

  return {
    reads,
    session: {
      campaignId: session.campaignId,
      system: session.system,
      sessionId: session.sessionId,
      get turn() {
        reads.count += 1;
        return turn;
      }
    }
  };
}

describe('CombatChanges', () => {
  it("publishes the session's new events once the change is committed", async () => {
    const { execute, session, sessionId, published } = await openCombat();

    await execute(session, startCombat);
    published.splice(0);
    await execute(session, { kind: 'end_combat', encounterId: 'enc_1' });

    expect(published).toStrictEqual([new CombatEndedEvent(sessionId, 'enc_1')]);
  });

  it('logs the commit in the turn in progress, reading the turn once', async () => {
    const { execute, session: plainSession, sessionId, eventLog } = await openCombat();
    const { session, reads } = countingTurnReads(plainSession);

    const result = await execute(session, { kind: 'advance_time', unit: 'minute', amount: 10 });

    expect(reads.count).toBe(1);
    expect(eventLog.listRecent(sessionId)).toEqual([
      expect.objectContaining({
        kind: 'progression_committed',
        payload: {
          committedRecords: result.committedRecords,
          derivedContexts: [{ kind: 'elapsed_time', unit: 'minute', amount: 10 }]
        },
        visibility: 'public',
        turnId: plainSession.turn?.turnId,
        policyVersionId: 1
      })
    ]);
  });

  it('reads no turn for a change the domain refuses', async () => {
    const { execute, session: plainSession } = await openCombat();
    const { session, reads } = countingTurnReads(plainSession);

    await expect(execute(session, { kind: 'end_combat', encounterId: 'enc_1' })).rejects.toThrow(
      'Active encounter not found: enc_1'
    );
    expect(reads.count).toBe(0);
  });

  it('stores, logs and publishes nothing of a change whose records fail validation', async () => {
    const { execute, session, sessionId, progression, eventLog, published } = await openCombat();

    await expect(
      execute(session, { kind: 'advance_time', unit: 'minute', amount: Number.NaN })
    ).rejects.toThrow(/Invalid progression record "time_advanced"/);
    expect(progression.listBySession(sessionId)).toEqual([]);
    expect(eventLog.listRecent(sessionId)).toEqual([]);
    expect(published).toEqual([]);
  });

  it.each([
    {
      ended: 'its turn failed',
      end: ({ moduleRef, session }: CombatFixture) => {
        moduleRef.get(TurnRepository).fail(defined(session.turn).turnId);
      },
      refusal: ({ session }: CombatFixture) =>
        `Turn ${defined(session.turn).turnId} has already failed`
    },
    {
      ended: 'its session ended',
      end: ({ db, sessionId }: CombatFixture) => {
        db.prepare("UPDATE sessions SET status = 'closed' WHERE id = ?").run(sessionId);
      },
      refusal: ({ sessionId }: CombatFixture) => `Session ${sessionId} has ended`
    }
  ])(
    'rolls back the progression records of a change whose log the event log refuses, because $ended',
    async ({ end, refusal }) => {
      const fixture = await openCombat();
      const { execute, session, sessionId, progression, eventLog, published } = fixture;
      end(fixture);

      await expect(
        execute(session, { kind: 'advance_time', unit: 'minute', amount: 10 })
      ).rejects.toThrow(refusal(fixture));
      expect(progression.listBySession(sessionId)).toEqual([]);
      expect(eventLog.listRecent(sessionId)).toEqual([]);
      expect(published).toEqual([]);
    }
  );

  it('refuses a change outside a turn in words that say what to do, and stores nothing of it', async () => {
    const { execute, session, sessionId, progression, published } = await openCombat();
    const outsideTurn: SessionContext = {
      campaignId: session.campaignId,
      system: session.system,
      sessionId
    };

    await expect(
      execute(outsideTurn, { kind: 'advance_time', unit: 'minute', amount: 10 })
    ).rejects.toThrow(
      'Combat can only change during a turn, and no turn is in progress. Begin a turn, then make the change again.'
    );
    expect(progression.listBySession(sessionId)).toEqual([]);
    expect(published).toEqual([]);
  });

  it('publishes the events of a change in the order the session applied them', async () => {
    const { execute, session, sessionId, published } = await openCombat();

    await execute(session, startCombat);

    expect(published[0]).toStrictEqual(new CombatStartedEvent(sessionId, 'enc_1'));
    expect(published.map((event) => event.constructor.name)).toEqual([
      'CombatStartedEvent',
      'CombatantAddedEvent',
      'InitiativeOrderSetEvent',
      'RoundAdvancedEvent',
      'CombatTurnStartedEvent',
      'ActionSlotOpenedEvent',
      'ActionSlotOpenedEvent'
    ]);
  });
});
