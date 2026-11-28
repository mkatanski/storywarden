import { afterEach, describe, expect, it } from 'vitest';
import { closeChecks, openChecks } from '../../testing/checks-fixture';
import { checksSession } from '../../testing/checks-systems';
import type { CheckProfile, CheckSubject } from '../../domain/check.types';
import { AttackResolvedEvent } from '../../domain/events/attack-resolved.event';
import { InvalidCheckRequestError } from '../../domain/invalid-check-request.error';
import { ResolveAttackCommand } from './resolve-attack.command';
import { ResolveAttackHandler } from './resolve-attack.handler';

afterEach(closeChecks);

const longsword: CheckProfile = {
  id: 'longsword',
  kind: 'attack',
  modifier: {
    terms: [{ label: 'Hit bonus', source: 'derived_cache', scope: 'actor', path: '/hit' }]
  },
  target: {
    label: 'Armor Class',
    targetKind: 'armor_class',
    source: 'derived_cache',
    scope: 'opponent',
    path: '/armor_class'
  }
};
const hero: CheckSubject = { moduleSheet: {}, derivedCache: { hit: 5 } };
const wolf: CheckSubject = { moduleSheet: {}, derivedCache: { armor_class: 14 } };
const actorSubject = { kind: 'character' as const, id: 'pc-1' };
const opponentSubject = { kind: 'encounter_entity' as const, id: 'wolf-1' };

function openAttacks() {
  return openChecks([longsword], (subject) =>
    subject.id === 'pc-1' ? hero : subject.id === 'wolf-1' ? wolf : null
  );
}

describe('ResolveAttackHandler', () => {
  it("resolves the attack against the opponent's sheet, logs it, then publishes AttackResolvedEvent", async () => {
    const { moduleRef, eventLog, published } = await openAttacks();

    const result = await moduleRef.get(ResolveAttackHandler).execute(
      new ResolveAttackCommand(checksSession, {
        profileId: 'longsword',
        actorSubject,
        opponentSubject,
        actor: { source: 'rolled', seed: 7 }
      })
    );

    expect(result).toMatchObject({
      kind: 'attack',
      opponentSubject,
      total: 18,
      target: { kind: 'armor_class', value: 14, visibility: 'public' }
    });
    expect(eventLog.events).toEqual([
      {
        sessionId: 'session-1',
        kind: 'resolution_resolved',
        payload: result,
        visibility: 'public',
        metadata: { turnId: 'turn-1', policyVersionId: 1 }
      }
    ]);
    expect(published).toEqual([new AttackResolvedEvent('session-1', result)]);
  });

  it('refuses an attack with neither an opponent nor a target override, and logs nothing', async () => {
    const { commandBus, eventLog, published } = await openAttacks();
    const attack = commandBus.execute(
      new ResolveAttackCommand(checksSession, {
        profileId: 'longsword',
        actorSubject,
        actor: { source: 'rolled', seed: 7 }
      })
    );

    await expect(attack).rejects.toThrow(
      'Attack resolution requires opponentSubject when targetOverride is not provided'
    );
    await expect(attack).rejects.toThrow(InvalidCheckRequestError);
    expect(eventLog.events).toEqual([]);
    expect(published).toEqual([]);
  });
});
