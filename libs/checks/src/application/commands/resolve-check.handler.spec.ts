import { afterEach, describe, expect, it } from 'vitest';
import type { SessionContext, TurnMetadata } from '@storywarden/shared/domain';
import { closeChecks, openChecks } from '../../testing/checks-fixture';
import { checksCampaign, checksSession } from '../../testing/checks-systems';
import type {
  CheckProfile,
  CheckResolutionRequest,
  CheckSubject,
  ParticipantRequest
} from '../../domain/check.types';
import { CheckResolvedEvent } from '../../domain/events/check-resolved.event';
import { ResolveCheckCommand } from './resolve-check.command';
import { ResolveCheckHandler } from './resolve-check.handler';

afterEach(closeChecks);

const stealth: CheckProfile = {
  id: 'stealth',
  kind: 'check',
  modifier: {
    terms: [{ label: 'Stealth', source: 'derived_cache', scope: 'actor', path: '/stealth' }]
  }
};
const hero: CheckSubject = { moduleSheet: {}, derivedCache: { stealth: 5 } };

function checkRequest(actor: ParticipantRequest): CheckResolutionRequest {
  return {
    profileId: 'stealth',
    actorSubject: { kind: 'character', id: 'pc-1' },
    actor,
    target: { kind: 'dc', value: 12, visibility: 'public' }
  };
}

function openStealthChecks() {
  return openChecks([stealth], (subject) => (subject.id === 'pc-1' ? hero : null));
}

describe('ResolveCheckHandler', () => {
  it("resolves the check, logs it in the session's turn, then publishes CheckResolvedEvent", async () => {
    const { moduleRef, eventLog, published } = await openStealthChecks();

    const result = await moduleRef
      .get(ResolveCheckHandler)
      .execute(new ResolveCheckCommand(checksSession, checkRequest({ source: 'rolled' })));

    // The roll draws the fixture's seed, 7, a natural 6 on a d20. It keeps the seed and the
    // version of the algorithm that rolled it, and the log keeps both with the roll.
    expect(result).toMatchObject({
      kind: 'check',
      profileId: 'stealth',
      classification: 'failure',
      rolls: [{ notation: '1d20', seed: 7, rollAlgorithm: 2, rolls: [6], naturalD20: 6 }],
      modifiers: [{ label: 'Stealth', value: 5, source: 'derived_cache' }],
      total: 11
    });
    expect(eventLog.events).toEqual([
      {
        sessionId: 'session-1',
        kind: 'resolution_resolved',
        payload: result,
        visibility: 'public',
        turn: { turnId: 'turn-1', policyVersionId: 1 }
      }
    ]);
    expect(published).toEqual([new CheckResolvedEvent('session-1', result)]);
  });

  it('logs a hidden-roll resolution with hidden visibility', async () => {
    const { commandBus, eventLog } = await openStealthChecks();

    const hiddenCheck = await commandBus.execute(
      new ResolveCheckCommand(checksSession, checkRequest({ source: 'hidden_roll' }))
    );

    expect(hiddenCheck.rollVisibility).toBe('hidden');
    expect(eventLog.events).toEqual([
      {
        sessionId: 'session-1',
        kind: 'resolution_resolved',
        payload: hiddenCheck,
        visibility: 'gm_hidden',
        turn: { turnId: 'turn-1', policyVersionId: 1 }
      }
    ]);
  });

  it('logs no turn for a session without one', async () => {
    const { commandBus, eventLog } = await openStealthChecks();
    const session: SessionContext = { ...checksCampaign, sessionId: 'session-1' };

    await commandBus.execute(new ResolveCheckCommand(session, checkRequest({ source: 'rolled' })));

    expect(eventLog.events.map((event) => event.turn)).toEqual([undefined]);
  });

  it('reads the turn only to log a resolved check, and publishes nothing when the log fails', async () => {
    const { commandBus, eventLog, published } = await openStealthChecks();
    const session: SessionContext = {
      ...checksCampaign,
      sessionId: 'session-1',
      get turn(): TurnMetadata {
        throw new SyntaxError('The turn cannot be read');
      }
    };

    await expect(
      commandBus.execute(
        new ResolveCheckCommand(session, {
          ...checkRequest({ source: 'rolled' }),
          profileId: 'nope'
        })
      )
    ).rejects.toThrow('Resolution profile not found: nope');
    await expect(
      commandBus.execute(new ResolveCheckCommand(session, checkRequest({ source: 'rolled' })))
    ).rejects.toThrow(SyntaxError);
    expect(eventLog.events).toEqual([]);
    expect(published).toEqual([]);
  });
});
