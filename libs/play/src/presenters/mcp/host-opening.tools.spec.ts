import { afterEach, describe, it } from 'vitest';
import { z } from 'zod';
import { expect } from '@storywarden/shared/testing';
import {
  closeHostConnections,
  openHostConnection,
  openPlayingHostConnection,
  type PlayingHostConnection
} from '../../testing/host-connection';
import { sessionEvents } from '../../testing/session-records';
import { HostToolRegistries } from './host-tool-registries';

afterEach(closeHostConnections);

const begunOpening = z.object({
  openingKind: z.enum(['new_session', 'resume']),
  brief: z.object({
    request: z.string(),
    instructions: z.string(),
    contextPacket: z.record(z.string(), z.unknown()),
    locale: z.string().nullable()
  })
});

const OPENING = 'Ash drifts over the gate. A horn sounds from the watchtower.';

function eventsOf({ storage, session }: PlayingHostConnection) {
  return sessionEvents(storage, session.sessionId).map((event) => [event.kind, event.turnId]);
}

function turnsOf({ storage, session }: PlayingHostConnection) {
  return storage.db.prepare('SELECT status FROM turns WHERE session_id = ?').all(session.sessionId);
}

describe('HostOpeningTools', () => {
  it("begins a new session's opening with the brief to narrate it from, and records the narration", async () => {
    const context = await openPlayingHostConnection();

    const { openingKind, brief } = begunOpening.parse(
      await context.tools.execute('begin_session_opening', {})
    );

    expect(openingKind).toBe('new_session');
    expect(brief).toMatchObject({
      request: 'Open the next session of the campaign and set the immediate situation.',
      locale: 'en',
      contextPacket: { party: [expect.objectContaining({ id: context.characterId })] }
    });
    // The module's opening prompt joins the standing instructions.
    expect(brief.instructions).toContain('Start the session with a short recap');
    await expect(
      context.tools.execute('record_session_opening', { narration: OPENING })
    ).resolves.toEqual({ status: 'recorded' });
    expect(eventsOf(context)).toEqual([
      ['session_opening_started', null],
      ['session_briefing_generated', null],
      ['session_opening_completed', null]
    ]);
  });

  it('ends the implicit turn that mechanics during the opening opened when it records the opening', async () => {
    const context = await openPlayingHostConnection();
    await context.tools.execute('begin_session_opening', {});
    await context.tools.execute('update_scene_state', { title: 'The Ash Gate' });

    await context.tools.execute('record_session_opening', { narration: OPENING });

    const turnId = sessionEvents(context.storage, context.session.sessionId)[1]?.turnId;
    expect(turnId).toEqual(expect.any(String));
    expect(eventsOf(context)).toEqual([
      ['session_opening_started', null],
      ['implicit_turn_opened', turnId],
      ['scene_updated', turnId],
      ['session_briefing_generated', null],
      ['session_opening_completed', null]
    ]);
    expect(turnsOf(context)).toEqual([{ status: 'completed' }]);
  });

  it('resumes a session whose opening the player has seen with a briefing, also on a new connection', async () => {
    const context = await openPlayingHostConnection();
    await context.tools.execute('begin_session_opening', {});
    await context.tools.execute('record_session_opening', { narration: OPENING });
    const other = context.app.get(HostToolRegistries).connect();
    await other.execute('choose_campaign', { campaignId: context.campaignId });
    await other.execute('open_session', {});

    const resumed = begunOpening.parse(await other.execute('begin_session_opening', {}));

    expect(resumed.openingKind).toBe('resume');
    expect(resumed.brief.request).toBe(
      'Reconnect to the already-open session and brief the player before their next move.'
    );
  });

  it('fails the begun opening with the reason, so it can begin again as new', async () => {
    const context = await openPlayingHostConnection();
    await context.tools.execute('begin_session_opening', {});

    await expect(
      context.tools.execute('fail_session_opening', { reason: 'The player left.' })
    ).resolves.toEqual({ status: 'failed' });

    expect(
      begunOpening.parse(await context.tools.execute('begin_session_opening', {})).openingKind
    ).toBe('new_session');
    expect(eventsOf(context).map(([kind]) => kind)).toEqual([
      'session_opening_started',
      'session_opening_failed',
      'session_opening_started'
    ]);
  });

  it('records or fails no opening that was not begun, and begins none during a begun turn', async () => {
    const context = await openPlayingHostConnection();

    await expect(
      context.tools.execute('record_session_opening', { narration: OPENING })
    ).rejects.toThrow("The session's opening was not begun: begin it first");
    await context.tools.execute('begin_turn', { playerInput: 'I look around.' });
    await expect(context.tools.execute('begin_session_opening', {})).rejects.toThrow(
      /is still in progress: complete or fail it first/
    );
  });

  it('needs an open session, and names the tool that opens one', async () => {
    const { tools } = await openHostConnection();

    for (const [name, input] of [
      ['begin_session_opening', {}],
      ['record_session_opening', { narration: OPENING }],
      ['fail_session_opening', { reason: 'The player left.' }]
    ] as const) {
      await expect(tools.execute(name, input), name).rejects.toThrow(
        'No session is open: call open_session first.'
      );
    }
  });
});
