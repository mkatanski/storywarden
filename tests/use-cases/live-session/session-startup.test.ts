import { afterEach, describe, it } from 'vitest';
import { expect } from '../../support/expect.js';
import { defined } from '../../support/defined.js';
import { createSessionRuntime } from '#composition/session-runtime.js';
import type { EventMetadata } from '#domains/audit/index.js';
import { runSessionStartup } from '#use-cases/live-session/session-startup.js';
import {
  closeSessionFixtures,
  createSessionFixture,
  listEvents,
  seedCharactersNeedingReconciliation,
  SESSION_ID,
  sessionInput
} from '../../support/session-runtime-fixture.js';

afterEach(closeSessionFixtures);

describe('runSessionStartup', () => {
  it('indexes rules and reconciles only scoped characters at startup', async () => {
    const fixture = await createSessionFixture();
    const { storage, campaignRuntime } = fixture;
    const characterId = seedCharactersNeedingReconciliation(fixture);
    const runtime = createSessionRuntime(campaignRuntime, sessionInput());

    runSessionStartup(runtime);

    const reconciled = listEvents(storage, 'character_state_reconciled');

    expect(
      storage.rules.rules.search('initiative', { packId: campaignRuntime.rulesPack.id })
    ).not.toEqual([]);
    expect(reconciled).toHaveLength(1);
    expect(reconciled[0]?.payload).toEqual(expect.objectContaining({ characterId }));

    runSessionStartup(runtime);

    expect(listEvents(storage, 'character_state_reconciled')).toHaveLength(1);
  });

  it('stamps startup events with the metadata current at append time', async () => {
    const fixture = await createSessionFixture();
    const { storage, turn, campaignRuntime } = fixture;
    let current: Required<EventMetadata> | undefined = undefined;
    const runtime = createSessionRuntime(
      campaignRuntime,
      sessionInput({ getEventMetadata: () => current })
    );

    seedCharactersNeedingReconciliation(fixture);
    current = { turnId: turn.id, policyVersionId: 1 };
    runSessionStartup(runtime);

    const reconciled = defined(
      listEvents(storage, 'character_state_reconciled').at(0),
      'reconciled event'
    );

    expect(reconciled.turnId).toBe(turn.id);
  });

  it('leaves pending narrative influences alone', async () => {
    const { storage, turn, campaignRuntime } = await createSessionFixture();
    const runtime = createSessionRuntime(campaignRuntime, sessionInput());
    // A GM response makes the influence finalizable, so a drain at startup would remove it.
    const gmResponseEventId = storage.audit.eventLog.append(
      SESSION_ID,
      'gm_response',
      { text: 'The door creaks open.' },
      'public',
      { turnId: turn.id, policyVersionId: 1 }
    );

    storage.audit.turns.recordGmResponseEventId({ id: turn.id, gmResponseEventId });
    storage.narrative.pendingNarrativeInfluences.enqueue({
      explanationRef: 'x',
      turnId: turn.id,
      policyVersionId: 1,
      stateIds: [],
      visibility: 'owner_audit',
      summary: 's'
    });
    runSessionStartup(runtime);

    expect(storage.narrative.pendingNarrativeInfluences.listByTurn(turn.id)).toHaveLength(1);
  });
});
