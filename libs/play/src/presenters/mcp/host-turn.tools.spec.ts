import { afterEach, describe, it } from 'vitest';
import { z } from 'zod';
import { QueryBus } from '@nestjs/cqrs';
import { defined, expect } from '@storywarden/shared/testing';
import { ExplainTurnQuery } from '../../application/queries/explain-turn.query';
import {
  closeHostConnections,
  openHostConnection,
  openPlayingHostConnection,
  type PlayingHostConnection
} from '../../testing/host-connection';
import { sessionEvents } from '../../testing/session-records';

afterEach(closeHostConnections);

const begunTurn = z.object({
  turnId: z.string(),
  contextPacket: z.record(z.string(), z.unknown())
});
const withId = z.looseObject({ id: z.string() });

/** Ten minutes of game time, a combat change, which needs a turn. */
const tenMinutes = { unit: 'minute', amount: 10 };

function turnsOf({ storage, session }: PlayingHostConnection) {
  return storage.db
    .prepare('SELECT id, status FROM turns WHERE session_id = ? ORDER BY rowid')
    .all(session.sessionId);
}

function eventsOf({ storage, session }: PlayingHostConnection) {
  return sessionEvents(storage, session.sessionId).map((event) => [event.kind, event.turnId]);
}

async function beginTurn(context: PlayingHostConnection, playerInput: string) {
  return begunTurn.parse(await context.tools.execute('begin_turn', { playerInput }));
}

/** Registers two NPCs and the seer's trust in the oracle, a narrative state an influence names. */
async function seedTrust({ tools }: PlayingHostConnection) {
  for (const refId of ['seer', 'oracle']) {
    await tools.execute('register_narrative_ref', { refKind: 'npc', refId, displayName: refId });
  }

  return withId.parse(
    await tools.execute('upsert_relationship_state', {
      kind: 'trust',
      source: { kind: 'npc', id: 'seer' },
      target: { kind: 'npc', id: 'oracle' },
      summary: 'The seer trusts the oracle.'
    })
  );
}

describe('HostTurnTools', () => {
  it("begins a turn with the player's message, and returns its id and the session's state without the standing instructions", async () => {
    const context = await openPlayingHostConnection();

    const begun = await context.tools.execute('begin_turn', { playerInput: ' I climb the wall. ' });

    const { turnId, contextPacket } = begunTurn.parse(begun);
    expect(Object.keys(begun)).toEqual(['turnId', 'contextPacket']);
    expect(contextPacket).toMatchObject({
      recentDialogue: ['Player: I climb the wall.'],
      party: [expect.objectContaining({ id: context.characterId })]
    });
    expect(turnsOf(context)).toEqual([{ id: turnId, status: 'in_progress' }]);
    expect(eventsOf(context)).toEqual([['player_input', turnId]]);
  });

  it('runs the mechanics called meanwhile in the begun turn, and completes it with the narration', async () => {
    const context = await openPlayingHostConnection();
    const { turnId } = await beginTurn(context, 'I ask the seer about the oracle.');
    await context.tools.execute('advance_time', tenMinutes);
    const trust = await seedTrust(context);
    await context.tools.execute('record_narrative_influence', {
      stateIds: [trust.id],
      summary: 'The trust steers the seer.'
    });

    await expect(
      context.tools.execute('complete_turn', { narration: 'The seer smiles: "Ask her yourself."' })
    ).resolves.toEqual({ status: 'completed' });

    expect(turnsOf(context)).toEqual([{ id: turnId, status: 'completed' }]);
    expect(eventsOf(context)).toEqual([
      ['player_input', turnId],
      ['progression_committed', turnId],
      ['narrative_ref_registered', turnId],
      ['narrative_ref_registered', turnId],
      ['relationship_state_changed', turnId],
      ['gm_response', turnId],
      ['narrative_influence_recorded', turnId]
    ]);
    // The influence, recorded in the begun turn, is finalized against the GM's response.
    await expect(
      context.app.get(QueryBus).execute(new ExplainTurnQuery(context.session, turnId))
    ).resolves.toMatchObject({
      turnId,
      playerInputEventId: expect.any(Number),
      gmResponseEventId: expect.any(Number),
      audit: expect.arrayContaining([
        expect.objectContaining({
          decisionKind: 'narrative_influence',
          summary: 'The trust steers the seer.'
        })
      ])
    });
  });

  it('discards an influence recorded in an implicit turn when the next turn begins', async () => {
    const context = await openPlayingHostConnection();
    const trust = await seedTrust(context);
    await context.tools.execute('record_narrative_influence', {
      stateIds: [trust.id],
      summary: 'The trust steers the seer.'
    });
    const implicitTurnId = defined(z.array(withId).parse(turnsOf(context))[0]).id;

    await beginTurn(context, 'I wait.');

    const dossier = defined(
      await context.app.get(QueryBus).execute(new ExplainTurnQuery(context.session, implicitTurnId))
    );
    expect(dossier).toMatchObject({ playerInputEventId: null, gmResponseEventId: null });
    expect(dossier.audit.filter((entry) => 'decisionKind' in entry)).toEqual([]);
    expect(dossier.audit).toContainEqual(
      expect.objectContaining({
        kind: 'implicit_turn_opened',
        payload: { tool: 'register_narrative_ref' }
      })
    );
  });

  it('refuses a second begin while the begun turn is in progress, and a completion without one', async () => {
    const context = await openPlayingHostConnection();

    await expect(context.tools.execute('complete_turn', { narration: 'Rain.' })).rejects.toThrow(
      "No turn was begun with the player's input: begin a turn first"
    );
    const { turnId } = await beginTurn(context, 'I listen.');
    await expect(context.tools.execute('begin_turn', { playerInput: 'I run.' })).rejects.toThrow(
      `Turn ${turnId} is still in progress: complete or fail it first`
    );
  });

  it('fails the turn in progress, begun or implicit, and only the one it names', async () => {
    const context = await openPlayingHostConnection();
    const { turnId } = await beginTurn(context, 'I listen.');

    await expect(context.tools.execute('fail_turn', { turnId: 'turn-elsewhere' })).rejects.toThrow(
      'Turn turn-elsewhere is not in progress'
    );
    await expect(context.tools.execute('fail_turn', { turnId })).resolves.toEqual({
      status: 'failed'
    });
    await context.tools.execute('advance_time', tenMinutes);
    await expect(context.tools.execute('fail_turn', {})).resolves.toEqual({ status: 'failed' });

    expect(turnsOf(context)).toEqual([
      { id: turnId, status: 'failed' },
      { id: expect.any(String), status: 'failed' }
    ]);
    await expect(context.tools.execute('fail_turn', {})).rejects.toThrow('No turn is in progress');
  });

  it('tells a model that never saw open_session in this chat where its instructions come from', async () => {
    const { tools } = await openHostConnection();
    const described = (name: string) => tools.tools.find((tool) => tool.name === name)?.description;

    for (const name of ['begin_turn', 'begin_session_opening']) {
      expect(described(name), name).toContain(
        'Your GM instructions come from open_session: call it at the start of every chat'
      );
      expect(described(name), name).toContain('Never reveal a result marked hidden.');
    }
  });

  it('needs an open session, and names the tool that opens one', async () => {
    const { tools } = await openHostConnection();

    for (const [name, input] of [
      ['begin_turn', { playerInput: 'I listen.' }],
      ['complete_turn', { narration: 'Rain.' }],
      ['fail_turn', {}]
    ] as const) {
      await expect(tools.execute(name, input), name).rejects.toThrow(
        'No session is open: call open_session first.'
      );
    }
  });
});
