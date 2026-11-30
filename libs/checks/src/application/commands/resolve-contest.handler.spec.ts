import { afterEach, describe, expect, it } from 'vitest';
import { closeChecks, openChecks } from '../../testing/checks-fixture';
import { checksSession } from '../../testing/checks-systems';
import type { CheckProfile, CheckSubject } from '../../domain/check.types';
import { ContestResolvedEvent } from '../../domain/events/contest-resolved.event';
import { ResolveContestCommand } from './resolve-contest.command';
import { ResolveContestHandler } from './resolve-contest.handler';

afterEach(closeChecks);

const grapple: CheckProfile = {
  id: 'grapple',
  kind: 'contest',
  actorModifier: {
    terms: [{ label: 'Athletics', source: 'derived_cache', scope: 'actor', path: '/athletics' }]
  },
  opponentModifier: {
    terms: [
      { label: 'Acrobatics', source: 'derived_cache', scope: 'opponent', path: '/acrobatics' }
    ]
  },
  ties: 'opponent_wins'
};
const hero: CheckSubject = { moduleSheet: {}, derivedCache: { athletics: 4 } };
const wolf: CheckSubject = { moduleSheet: {}, derivedCache: { acrobatics: 2 } };
const actorSubject = { kind: 'character' as const, id: 'pc-1' };
const opponentSubject = { kind: 'encounter_entity' as const, id: 'wolf-1' };

describe('ResolveContestHandler', () => {
  it('resolves the contest, logs it hidden when a roll is, then publishes ContestResolvedEvent', async () => {
    const { moduleRef, eventLog, published } = await openChecks(
      [grapple],
      (subject) => (subject.id === 'pc-1' ? hero : subject.id === 'wolf-1' ? wolf : null),
      [11, 7]
    );

    const result = await moduleRef.get(ResolveContestHandler).execute(
      new ResolveContestCommand(checksSession, {
        profileId: 'grapple',
        actorSubject,
        opponentSubject,
        actor: { source: 'rolled' },
        opponent: { source: 'hidden_roll' }
      })
    );

    expect(result).toMatchObject({
      kind: 'contest',
      rollVisibility: 'hidden',
      rolls: [{ seed: 11 }, { seed: 7 }],
      target: { kind: 'opposed_total', participant: 'opponent', visibility: 'hidden' }
    });
    expect(eventLog.events).toEqual([
      {
        sessionId: 'session-1',
        kind: 'resolution_resolved',
        payload: result,
        visibility: 'gm_hidden',
        turn: { turnId: 'turn-1', policyVersionId: 1 }
      }
    ]);
    expect(published).toEqual([new ContestResolvedEvent('session-1', result)]);
  });

  it('refuses an automatic participant before it looks the subjects up', async () => {
    const { commandBus, eventLog } = await openChecks([grapple], () => null);

    await expect(
      commandBus.execute(
        new ResolveContestCommand(checksSession, {
          profileId: 'grapple',
          actorSubject,
          opponentSubject,
          actor: { source: 'rolled' },
          opponent: { source: 'auto', reasonCode: 'pinned' }
        })
      )
    ).rejects.toThrow('Auto resolution is not supported for contests');
    expect(eventLog.events).toEqual([]);
  });
});
