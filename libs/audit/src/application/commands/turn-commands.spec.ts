import { afterEach, describe, it } from 'vitest';
import { defined, expect } from '@storywarden/shared/testing';
import { closeAudit, openAudit, type AuditFixture } from '../../testing/audit-fixture';
import { CompleteTurnCommand } from './complete-turn.command';
import { FailTurnCommand } from './fail-turn.command';
import { RecordGmResponseCommand } from './record-gm-response.command';
import { StartTurnCommand } from './start-turn.command';

afterEach(closeAudit);

/** Appends a public event of `kind` to the fixture's session, in `turnId` under policy 1. */
function appendInTurn(fixture: AuditFixture, kind: string, turnId: string): number {
  return fixture.eventLog.append(
    fixture.session.sessionId,
    kind,
    {},
    { visibility: 'public', turn: { turnId, policyVersionId: 1 } }
  );
}

describe('the turn commands', () => {
  it('start numbered turns under the active policy version', async () => {
    const fixture = await openAudit();
    const { commandBus, session } = fixture;

    await expect(commandBus.execute(new StartTurnCommand(session, 1))).resolves.toEqual({
      id: expect.any(String),
      sessionId: session.sessionId,
      sequence: 1,
      policyVersionId: 1,
      status: 'in_progress'
    });
    await expect(commandBus.execute(new StartTurnCommand(session, 1))).resolves.toMatchObject({
      sequence: 2
    });
    await expect(commandBus.execute(new StartTurnCommand(session, 2))).rejects.toThrow(
      `Cannot start turn for session ${session.sessionId} with inactive policy version 2`
    );
  });

  it('start no turn in a session that ended', async () => {
    const { commandBus, session, db } = await openAudit();
    db.prepare("UPDATE sessions SET status = 'closed' WHERE id = ?").run(session.sessionId);

    await expect(commandBus.execute(new StartTurnCommand(session, 1))).rejects.toThrow(
      `Cannot start turn for session ${session.sessionId}: the session has ended`
    );
  });

  it('record the GM response, then complete the turn with both events', async () => {
    const fixture = await openAudit();
    const { commandBus, session, turns } = fixture;
    const turn = await commandBus.execute(new StartTurnCommand(session, 1));
    const playerInputEventId = appendInTurn(fixture, 'player_input', turn.id);
    const gmResponseEventId = appendInTurn(fixture, 'gm_response', turn.id);

    await commandBus.execute(
      new RecordGmResponseCommand(session, { id: turn.id, gmResponseEventId })
    );
    expect(turns.get(turn.id)).toMatchObject({ status: 'in_progress', gmResponseEventId });

    await commandBus.execute(
      new CompleteTurnCommand(session, { id: turn.id, playerInputEventId, gmResponseEventId })
    );
    expect(turns.get(turn.id)).toMatchObject({
      status: 'completed',
      playerInputEventId,
      gmResponseEventId,
      completedAt: expect.any(String)
    });
    await expect(
      commandBus.execute(
        new CompleteTurnCommand(session, { id: turn.id, playerInputEventId, gmResponseEventId })
      )
    ).rejects.toThrow(`Cannot complete turn ${turn.id} because it is not in_progress`);
  });

  it('complete an implicit turn without input and response events', async () => {
    const fixture = await openAudit();
    const { commandBus, session, turns } = fixture;
    const turn = await commandBus.execute(new StartTurnCommand(session, 1));
    appendInTurn(fixture, 'implicit_turn_opened', turn.id);

    await commandBus.execute(new CompleteTurnCommand(session, { id: turn.id }));
    expect(turns.get(turn.id)).toMatchObject({
      status: 'completed',
      playerInputEventId: null,
      gmResponseEventId: null,
      completedAt: expect.any(String)
    });
  });

  it('fail a turn with the events it recorded, and refuse an event of another turn', async () => {
    const fixture = await openAudit();
    const { commandBus, session, turns } = fixture;
    const turn = await commandBus.execute(new StartTurnCommand(session, 1));
    const otherTurn = await commandBus.execute(new StartTurnCommand(session, 1));
    const playerInputEventId = appendInTurn(fixture, 'player_input', turn.id);
    const otherEventId = appendInTurn(fixture, 'player_input', otherTurn.id);

    await expect(
      commandBus.execute(
        new FailTurnCommand(session, { id: turn.id, playerInputEventId: otherEventId })
      )
    ).rejects.toThrow(
      `Cannot update turn ${turn.id} with event ${String(otherEventId)} not linked to that turn`
    );
    expect(defined(turns.get(turn.id)).status).toBe('in_progress');

    await commandBus.execute(new FailTurnCommand(session, { id: turn.id, playerInputEventId }));
    expect(turns.get(turn.id)).toMatchObject({
      status: 'failed',
      playerInputEventId,
      gmResponseEventId: null
    });
  });
});
