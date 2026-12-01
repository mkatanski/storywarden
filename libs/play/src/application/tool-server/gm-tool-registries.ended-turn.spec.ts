import { afterEach, describe, it } from 'vitest';
import { TurnEndedError } from '@storywarden/audit';
import { defined, expect } from '@storywarden/shared/testing';
import {
  closeLiveSessionContexts,
  openLiveSessionContext,
  type LiveSessionContext
} from '../../testing/live-session-context';
import type { PlayStorage } from '../../testing/play-storage';
import { sessionEvents } from '../../testing/session-records';
import { BeginGmTurnCommand } from '../commands/begin-gm-turn.command';
import { GmToolRegistries } from './gm-tool-registries';

// Two processes on one session: the TUI and the MCP host on one data directory. Each test opens a
// live session an external GM drives, then a second application context on the same data writes
// what another process would. The first one's next call of a tool that writes is refused by the
// event log, and nothing of it is stored.

afterEach(closeLiveSessionContexts);

/** Ten minutes of game time, a combat change, which stores progression records and logs them. */
const tenMinutes = { unit: 'minute', amount: 10 };

/** A live session an external GM drives, with its tools. */
async function openExternalGmSession() {
  const context = await openLiveSessionContext({ request: { gm: 'external' } });

  return { ...context, tools: context.app.get(GmToolRegistries).forSession(context.session) };
}

type ExternalGmSession = Awaited<ReturnType<typeof openExternalGmSession>>;

/** What the session stored: its events' kinds, oldest first, and its progression records. */
function stored({ storage, session }: Pick<LiveSessionContext, 'storage' | 'session'>) {
  return {
    events: sessionEvents(storage, session.sessionId).map(({ kind }) => kind),
    progressionRecords: countProgressionRecords(storage, session.sessionId)
  };
}

function countProgressionRecords(storage: PlayStorage, sessionId: string) {
  return storage.db
    .prepare('SELECT COUNT(*) AS count FROM progression_records WHERE session_id = ?')
    .get(sessionId);
}

describe('GmToolRegistries when another process ended what the live session plays', () => {
  it.each([
    {
      turn: 'begun',
      begin: async ({ commandBus, session }: ExternalGmSession) => {
        await commandBus.execute(new BeginGmTurnCommand(session, 'I wait for dusk.'));
      }
    },
    {
      turn: 'implicit',
      begin: async ({ tools }: ExternalGmSession) => {
        await tools.execute('advance_time', tenMinutes);
      }
    }
  ])(
    'refuses the next call of a tool that writes in a $turn turn that another process abandoned',
    async ({ begin }) => {
      const first = await openExternalGmSession();
      await begin(first);
      const { turnId } = defined(first.session.turn);

      // Another process opens the session, and abandons the turn the first one has in progress.
      const other = await openLiveSessionContext({
        request: { gm: 'external' },
        dataDir: first.dataDir
      });
      const before = stored(first);

      const refused = first.tools.execute('advance_time', tenMinutes);

      await expect(refused).rejects.toThrow(TurnEndedError);
      await expect(refused).rejects.toThrow(`Turn ${turnId} has already failed`);
      expect(stored(first)).toEqual(before);
      expect(before.events).toContain('turn_abandoned');
      expect(other.storage.turns.get(turnId)?.status).toBe('failed');
    }
  );

  it('refuses the next call of a tool that writes in an implicit turn once another process ended the session', async () => {
    const first = await openExternalGmSession();
    await first.tools.execute('advance_time', tenMinutes);
    const { turnId } = defined(first.session.turn);

    // Another process ends the session without opening it, as `/campaign end-session` does.
    first.storage.campaign.sessions.close(first.session.sessionId);
    const before = stored(first);

    await expect(first.tools.execute('advance_time', tenMinutes)).rejects.toThrow(
      `Session ${first.session.sessionId} has ended, so nothing more can be recorded in its turn ${turnId}`
    );
    expect(stored(first)).toEqual(before);
    expect(first.storage.turns.get(turnId)?.status).toBe('in_progress');
  });
});
