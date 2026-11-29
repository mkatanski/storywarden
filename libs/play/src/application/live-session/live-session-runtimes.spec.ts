import { describe, expect, it } from 'vitest';
import { sessionContextOf } from '../play-contexts';
import { LiveSessionRuntimes } from './live-session-runtimes';

const campaign = {
  campaignId: 'campaign-1',
  system: { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' }
};

function openExternalSession() {
  const runtimes = new LiveSessionRuntimes();
  const session = sessionContextOf(campaign, 'session-1', () => runtimes.turnOf(session));

  runtimes.register(session, null);

  return { runtimes, session };
}

describe('LiveSessionRuntimes', () => {
  it('runs the turn changes of a session one at a time, each with the turn the last one left', async () => {
    const { runtimes, session } = openExternalSession();
    const steps: string[] = [];
    const turn = { turnId: 'turn-1', policyVersionId: 1 };

    const first = runtimes.changeTurn(session, async ({ turn: active }) => {
      steps.push(`first sees ${active?.turn.turnId ?? 'none'}`);
      await Promise.resolve();
      runtimes.setActiveTurn(session, { kind: 'implicit', turn });
      steps.push('first done');
    });
    const second = runtimes.changeTurn(session, ({ turn: active }) => {
      steps.push(`second sees ${active?.turn.turnId ?? 'none'}`);
      return Promise.resolve(active?.turn);
    });

    await first;
    await expect(second).resolves.toEqual(turn);
    expect(steps).toEqual(['first sees none', 'first done', 'second sees turn-1']);
    expect(session.turn).toEqual(turn);
  });

  it('runs the next change after one that failed', async () => {
    const { runtimes, session } = openExternalSession();

    await expect(
      runtimes.changeTurn(session, () => Promise.reject(new Error('The change failed.')))
    ).rejects.toThrow('The change failed.');
    await expect(runtimes.changeTurn(session, () => Promise.resolve('next'))).resolves.toBe('next');
  });

  it('has no internal GM for a session an external GM drives', () => {
    const { runtimes, session } = openExternalSession();

    expect(() => runtimes.gmOf(session)).toThrow(
      'Session session-1 has no internal GM: an external GM drives it'
    );
  });

  it('hands each change the begun step too', async () => {
    const { runtimes, session } = openExternalSession();
    runtimes.setLifecycleStep(session, { kind: 'session_opening', openingKind: 'resume' });

    await expect(
      runtimes.changeTurn(session, (progress) => Promise.resolve(progress))
    ).resolves.toEqual({
      turn: undefined,
      step: { kind: 'session_opening', openingKind: 'resume' }
    });
  });

  it('knows no turn of a session value it holds no runtime for, and rejects a change of one', async () => {
    const { runtimes, session } = openExternalSession();
    const copy = { ...session };

    expect(runtimes.turnOf(copy)).toBeUndefined();
    // A rejection, not a throw: the bus hands every handler's failure back as its promise.
    const change = runtimes.changeTurn(copy, () => Promise.resolve());

    await expect(change).rejects.toThrow('No live session is open for session session-1');
  });
});
