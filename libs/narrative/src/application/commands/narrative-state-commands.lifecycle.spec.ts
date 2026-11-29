import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { RegisteredNarrativeRef } from '../../domain/registered-narrative-ref';
import {
  closeNarrative,
  openNarrative,
  toolSpecDefinitions,
  type NarrativeFixture
} from '../../testing/narrative-fixture';
import { AdvanceNarrativeThreadCommand } from './advance-narrative-thread.command';
import { RecordNarrativeConsequenceCommand } from './record-narrative-consequence.command';
import { RegisterNarrativeRefCommand } from './register-narrative-ref.command';
import { ResolveNarrativeStateCommand } from './resolve-narrative-state.command';
import { UpsertRelationshipStateCommand } from './upsert-relationship-state.command';

afterEach(closeNarrative);

/** The narrative fixture with the NPCs `seer` and `oracle` and the location `sanctum`. */
async function openWithRefs(): Promise<NarrativeFixture> {
  const fixture = await openNarrative(toolSpecDefinitions());

  for (const [refKind, refId] of [
    ['npc', 'seer'],
    ['npc', 'oracle'],
    ['location', 'sanctum']
  ] as const) {
    await fixture.commandBus.execute(
      new RegisterNarrativeRefCommand(fixture.session, { refKind, refId, displayName: refId })
    );
  }

  return fixture;
}

function trustBetweenSeerAndOracle(fixture: NarrativeFixture) {
  return fixture.commandBus.execute(
    new UpsertRelationshipStateCommand(fixture.session, {
      kind: 'trust',
      source: { kind: 'npc', id: 'seer' },
      target: { kind: 'npc', id: 'oracle' },
      summary: 'The seer trusts the oracle.'
    })
  );
}

function threadOfTheSeer(fixture: NarrativeFixture, threadId?: string) {
  return fixture.commandBus.execute(
    new AdvanceNarrativeThreadCommand(fixture.session, {
      ...(threadId ? { threadId, nextStatus: 'open' as const } : {}),
      kind: 'unresolved_debt',
      title: "The seer's debt",
      subject: { kind: 'npc', id: 'seer' },
      target: { kind: 'location', id: 'sanctum' },
      summary: 'The seer owes the sanctum.'
    })
  );
}

function resolve(
  fixture: NarrativeFixture,
  request: Omit<ConstructorParameters<typeof ResolveNarrativeStateCommand>[1], 'reasonCode'>
) {
  return fixture.commandBus.execute(
    new ResolveNarrativeStateCommand(fixture.session, { ...request, reasonCode: 'settled' })
  );
}

/** What a rejected command must leave as it was: the event log and the published events. */
function trail(fixture: NarrativeFixture) {
  return {
    events: fixture.eventLog.listRecent(fixture.sessionId, 100).length,
    published: fixture.published.length
  };
}

describe('narrative state commands: lifecycle transitions', () => {
  it('rejects advancing a thread in a terminal status, which keeps its status', async () => {
    const fixture = await openWithRefs();
    const thread = await threadOfTheSeer(fixture);

    await resolve(fixture, { stateType: 'thread', stateId: thread.id, terminalStatus: 'closed' });
    const before = trail(fixture);

    await expect(threadOfTheSeer(fixture, thread.id)).rejects.toThrow(
      `Cannot advance thread ${thread.id}: it is closed`
    );
    expect(fixture.threads.get(thread.id)).toMatchObject({ status: 'closed' });
    expect(trail(fixture)).toEqual(before);
  });

  it('starts a new relationship instead of updating a retired one, which keeps its status and summary', async () => {
    const fixture = await openWithRefs();
    const relationship = await trustBetweenSeerAndOracle(fixture);

    await resolve(fixture, {
      stateType: 'relationship',
      stateId: relationship.id,
      terminalStatus: 'retired'
    });
    const retired = fixture.relationships.get(relationship.id);

    const started = await fixture.commandBus.execute(
      new UpsertRelationshipStateCommand(fixture.session, {
        kind: 'trust',
        source: { kind: 'npc', id: 'oracle' },
        target: { kind: 'npc', id: 'seer' },
        summary: 'Trust starts over.'
      })
    );

    expect(started).toMatchObject({ status: 'active', summary: 'Trust starts over.' });
    expect(started.id).not.toBe(relationship.id);
    expect(fixture.relationships.get(relationship.id)).toEqual(retired);
    expect(retired).toMatchObject({ status: 'retired', summary: 'The seer trusts the oracle.' });
  });

  it('rejects an upsert that asks a stored relationship for another visibility', async () => {
    const fixture = await openWithRefs();
    const relationship = await trustBetweenSeerAndOracle(fixture);
    const before = trail(fixture);

    await expect(
      fixture.commandBus.execute(
        new UpsertRelationshipStateCommand(fixture.session, {
          kind: 'trust',
          source: { kind: 'npc', id: 'oracle' },
          target: { kind: 'npc', id: 'seer' },
          summary: 'Now hidden.',
          visibility: 'gm_hidden'
        })
      )
    ).rejects.toThrow(`Cannot change relationship visibility for ${relationship.id}`);
    expect(fixture.relationships.get(relationship.id)).toMatchObject({ visibility: 'public' });
    expect(trail(fixture)).toEqual(before);
  });

  it('rejects resolving a state that is already terminal', async () => {
    const fixture = await openWithRefs();
    const consequence = await fixture.commandBus.execute(
      new RecordNarrativeConsequenceCommand(fixture.session, {
        kind: 'favor_owed',
        subject: { kind: 'npc', id: 'seer' },
        target: { kind: 'campaign', id: fixture.campaignId },
        scope: 'campaign',
        summary: 'The seer owes the campaign a favor.',
        detail: { clue: 'smoke' }
      })
    );

    await resolve(fixture, {
      stateType: 'consequence',
      stateId: consequence.id,
      terminalStatus: 'resolved'
    });
    const before = trail(fixture);

    await expect(
      resolve(fixture, {
        stateType: 'consequence',
        stateId: consequence.id,
        terminalStatus: 'retired'
      })
    ).rejects.toThrow(`Cannot resolve consequence ${consequence.id}: it is resolved`);
    expect(fixture.consequences.get(consequence.id)).toMatchObject({ status: 'resolved' });
    expect(trail(fixture)).toEqual(before);
  });

  it('rejects a resolution that names the state as its own replacement', async () => {
    const fixture = await openWithRefs();
    const thread = await threadOfTheSeer(fixture);
    const before = trail(fixture);

    await expect(
      resolve(fixture, {
        stateType: 'thread',
        stateId: thread.id,
        terminalStatus: 'superseded',
        replacementStateId: thread.id
      })
    ).rejects.toThrow(`Cannot resolve thread ${thread.id}: a state cannot replace itself`);
    expect(fixture.threads.get(thread.id)).toMatchObject({ status: 'open' });
    expect(trail(fixture)).toEqual(before);
  });

  it('keeps the errors of requests that failed before the lifecycle checks', async () => {
    const fixture = await openWithRefs();
    const thread = await threadOfTheSeer(fixture);

    await resolve(fixture, { stateType: 'thread', stateId: thread.id, terminalStatus: 'resolved' });

    await expect(
      resolve(fixture, {
        stateType: 'thread',
        stateId: thread.id,
        terminalStatus: 'superseded',
        replacementStateId: 'missing_state'
      })
    ).rejects.toThrow('Replacement narrative state not found: missing_state');
    await expect(
      resolve(fixture, { stateType: 'thread', stateId: thread.id, terminalStatus: 'retired' })
    ).rejects.toThrow('Invalid terminal transition for thread');
    await expect(
      fixture.commandBus.execute(
        new AdvanceNarrativeThreadCommand(fixture.session, {
          threadId: thread.id,
          kind: 'other_kind',
          title: "The seer's debt",
          summary: 'Another kind.'
        })
      )
    ).rejects.toThrow(`Cannot change thread kind for ${thread.id}`);
  });

  it('rejects registering a retired narrative ref again, which stays retired', async () => {
    const fixture = await openNarrative();

    fixture.narrativeRefs.save(
      RegisteredNarrativeRef.restore({
        campaignId: fixture.campaignId,
        refKind: 'npc',
        refId: 'retired_scout',
        displayName: 'Retired Scout',
        status: 'retired',
        metadataJson: '{}'
      })
    );
    const before = trail(fixture);

    await expect(
      fixture.commandBus.execute(
        new RegisterNarrativeRefCommand(fixture.session, {
          refKind: 'npc',
          refId: 'retired_scout',
          displayName: 'The Scout returns'
        })
      )
    ).rejects.toThrow('Cannot register narrative ref npc:retired_scout: it is retired');
    expect(fixture.narrativeRefs.get(fixture.campaignId, 'npc', 'retired_scout')).toMatchObject({
      displayName: 'Retired Scout',
      status: 'retired'
    });
    expect(trail(fixture)).toEqual(before);
  });
});
