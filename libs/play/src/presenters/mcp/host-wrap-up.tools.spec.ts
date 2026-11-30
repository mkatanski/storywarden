import { afterEach, describe, it } from 'vitest';
import { z } from 'zod';
import { EndSessionCommand, GetSessionQuery } from '@storywarden/campaigns';
import { QueryBus } from '@nestjs/cqrs';
import { expect } from '@storywarden/shared/testing';
import {
  closeHostConnections,
  openHostConnection,
  openPlayingHostConnection,
  type PlayingHostConnection
} from '../../testing/host-connection';
import { sessionEvents } from '../../testing/session-records';

afterEach(closeHostConnections);

const begunWrapUp = z.object({
  status: z.enum(['begun', 'already_ended', 'wrap_up_failed']),
  brief: z.object({ request: z.string(), instructions: z.string() }).nullable(),
  message: z.string().nullable()
});

const WRAP_UP = 'The gate closes behind you. The horn falls silent, for now.';

async function sessionStatus({ app, session }: PlayingHostConnection) {
  return (await app.get(QueryBus).execute(new GetSessionQuery(session.sessionId))).status;
}

/** Checks that the connection dropped its session: no session tool runs until one opens. */
async function expectSessionDropped({ tools }: PlayingHostConnection) {
  await expect(tools.execute('get_play_status', {})).resolves.toMatchObject({ session: null });
  await expect(tools.execute('get_scene_state', {})).rejects.toThrow(
    'No session is open: call open_session first.'
  );
}

describe('HostWrapUpTools', () => {
  it('begins the wrap-up with its brief, and recording it ends the session and drops it from the connection', async () => {
    const context = await openPlayingHostConnection();

    const begun = begunWrapUp.parse(await context.tools.execute('begin_session_wrap_up', {}));

    expect(begun).toMatchObject({ status: 'begun', message: null });
    expect(begun.brief?.request).toMatch(/^Close the session, summarize what changed/);
    expect(begun.brief?.instructions).toContain('Close the session with a concise recap');
    await expect(
      context.tools.execute('record_session_wrap_up', { narration: WRAP_UP })
    ).resolves.toEqual({ status: 'wrapped_up' });
    await expect(sessionStatus(context)).resolves.toBe('closed');
    expect(sessionEvents(context.storage, context.session.sessionId).map((e) => e.kind)).toEqual([
      'session_wrap_up_started',
      'session_wrap_up_completed'
    ]);
    await expectSessionDropped(context);
    await expect(context.tools.execute('open_session', {})).resolves.toMatchObject({
      session: { title: 'Session 2', resumed: false }
    });
  });

  it('ends the session when the wrap-up fails, and drops it', async () => {
    const context = await openPlayingHostConnection();
    await context.tools.execute('begin_session_wrap_up', {});

    await expect(
      context.tools.execute('fail_session_wrap_up', { reason: 'The player left.' })
    ).resolves.toEqual({ status: 'failed' });

    await expect(sessionStatus(context)).resolves.toBe('closed');
    await expectSessionDropped(context);
  });

  it('answers already_ended for a session that ended elsewhere, and drops it', async () => {
    const context = await openPlayingHostConnection();
    await context.commandBus.execute(new EndSessionCommand(context.session));

    await expect(context.tools.execute('begin_session_wrap_up', {})).resolves.toEqual({
      status: 'already_ended',
      brief: null,
      message: null
    });
    await expectSessionDropped(context);
  });

  it('records no wrap-up that was not begun, and keeps the session open', async () => {
    const context = await openPlayingHostConnection();

    await expect(
      context.tools.execute('record_session_wrap_up', { narration: WRAP_UP })
    ).rejects.toThrow("The session's wrap-up was not begun: begin it first");
    await expect(sessionStatus(context)).resolves.toBe('open');
    await expect(context.tools.execute('get_play_status', {})).resolves.toMatchObject({
      session: { id: context.session.sessionId }
    });
  });

  it('needs an open session, and names the tool that opens one', async () => {
    const { tools } = await openHostConnection();

    for (const [name, input] of [
      ['begin_session_wrap_up', {}],
      ['record_session_wrap_up', { narration: WRAP_UP }],
      ['fail_session_wrap_up', { reason: 'The player left.' }]
    ] as const) {
      await expect(tools.execute(name, input), name).rejects.toThrow(
        'No session is open: call open_session first.'
      );
    }
  });
});
