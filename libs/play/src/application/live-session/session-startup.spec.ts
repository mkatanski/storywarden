import { afterEach, describe, it } from 'vitest';
import { expect, defined } from '@storywarden/shared/testing';
import type { TurnMetadata } from '@storywarden/shared/domain';
import { EventLogRepository, TurnRepository } from '@storywarden/audit';
import { PendingNarrativeInfluenceRepository } from '@storywarden/narrative';
import { RulesRepository } from '@storywarden/rules';
import { SessionStartup } from './session-startup';
import {
  closeSessionFixtures,
  createSessionFixture,
  fixtureSession,
  listEvents,
  seedCharactersNeedingReconciliation,
  SESSION_ID
} from '../../testing/session-runtime-fixture';

afterEach(closeSessionFixtures);

describe('SessionStartup', () => {
  it('indexes rules and reconciles only scoped characters at startup', async () => {
    const fixture = await createSessionFixture();
    const { app } = fixture;
    const characterId = await seedCharactersNeedingReconciliation(fixture);
    const startup = app.get(SessionStartup);

    await startup.run(fixtureSession(fixture));

    const reconciled = listEvents(fixture, 'character_state_reconciled');

    expect(
      app.get<RulesRepository>(RulesRepository).search({
        packId: 'example-fantasy@0.2.0',
        term: 'initiative'
      })
    ).not.toEqual([]);
    expect(reconciled).toHaveLength(1);
    expect(reconciled[0]?.payload).toEqual(expect.objectContaining({ characterId }));

    await startup.run(fixtureSession(fixture));

    expect(listEvents(fixture, 'character_state_reconciled')).toHaveLength(1);
  });

  it('stamps startup events with the metadata current at append time', async () => {
    const fixture = await createSessionFixture();
    const { app, turn } = fixture;
    let current: TurnMetadata | undefined = undefined;
    const session = fixtureSession(fixture, () => current);

    await seedCharactersNeedingReconciliation(fixture);
    current = { turnId: turn.id, policyVersionId: 1 };
    await app.get(SessionStartup).run(session);

    const reconciled = defined(
      listEvents(fixture, 'character_state_reconciled').at(0),
      'reconciled event'
    );

    expect(reconciled.turnId).toBe(turn.id);
  });

  it('leaves pending narrative influences alone', async () => {
    const fixture = await createSessionFixture();
    const { app, turn } = fixture;
    const pendingNarrativeInfluences = app.get<PendingNarrativeInfluenceRepository>(
      PendingNarrativeInfluenceRepository
    );
    // A GM response makes the influence finalizable, so a drain at startup would remove it.
    const gmResponseEventId = app
      .get<EventLogRepository>(EventLogRepository)
      .append(
        SESSION_ID,
        'gm_response',
        { text: 'The door creaks open.' },
        { visibility: 'public', turn: { turnId: turn.id, policyVersionId: 1 } }
      );

    app.get<TurnRepository>(TurnRepository).recordGmResponseEventId({
      id: turn.id,
      gmResponseEventId
    });
    pendingNarrativeInfluences.enqueue({
      explanationRef: 'x',
      turnId: turn.id,
      policyVersionId: 1,
      stateIds: [],
      visibility: 'owner_audit',
      summary: 's'
    });
    await app.get(SessionStartup).run(fixtureSession(fixture));

    expect(pendingNarrativeInfluences.listByTurn(turn.id)).toHaveLength(1);
  });
});
