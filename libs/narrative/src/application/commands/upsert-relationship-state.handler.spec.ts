import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { RelationshipStateChangedEvent } from '../../domain/events/relationship-state-changed.event';
import {
  closeNarrative,
  openNarrative,
  toolSpecDefinitions
} from '../../testing/narrative-fixture';
import { RegisterNarrativeRefCommand } from './register-narrative-ref.command';
import { UpsertRelationshipStateCommand } from './upsert-relationship-state.command';
import { UpsertRelationshipStateHandler } from './upsert-relationship-state.handler';

afterEach(closeNarrative);

async function openWithNpcs() {
  const fixture = await openNarrative(toolSpecDefinitions());

  for (const refId of ['seer', 'oracle']) {
    await fixture.commandBus.execute(
      new RegisterNarrativeRefCommand(fixture.session, {
        refKind: 'npc',
        refId,
        displayName: refId
      })
    );
  }

  fixture.published.splice(0);
  return fixture;
}

describe('UpsertRelationshipStateHandler', () => {
  it('adds a relationship, then updates it by kind and endpoints, logging and publishing each change', async () => {
    const fixture = await openWithNpcs();
    const { campaignId, session, turn } = fixture;

    const added = await fixture.moduleRef.get(UpsertRelationshipStateHandler).execute(
      new UpsertRelationshipStateCommand(session, {
        kind: 'trust',
        source: { kind: 'npc', id: 'seer' },
        target: { kind: 'npc', id: 'oracle' },
        summary: 'The seer trusts the oracle.',
        strengthValue: 2
      })
    );
    const updated = await fixture.commandBus.execute(
      new UpsertRelationshipStateCommand(session, {
        kind: 'trust',
        source: { kind: 'npc', id: 'oracle' },
        target: { kind: 'npc', id: 'seer' },
        summary: 'The trust deepens.'
      })
    );
    const payloadOf = (summary: string, strengthValue: number | null) => ({
      stateId: added.id,
      kind: 'trust',
      source: { kind: 'npc', id: 'oracle' },
      target: { kind: 'npc', id: 'seer' },
      summary,
      visibility: 'public' as const,
      promotion: 'none' as const,
      status: 'active' as const,
      strengthValue,
      rankKey: null
    });

    expect(updated).toMatchObject({
      id: added.id,
      summary: 'The trust deepens.',
      strengthValue: null
    });
    expect(fixture.eventLog.listRecent(fixture.sessionId, 2).reverse()).toEqual([
      expect.objectContaining({
        kind: 'relationship_state_changed',
        visibility: 'public',
        turnId: turn.id,
        payload: payloadOf('The seer trusts the oracle.', 2)
      }),
      expect.objectContaining({
        kind: 'relationship_state_changed',
        payload: payloadOf('The trust deepens.', null)
      })
    ]);
    expect(fixture.published).toEqual([
      new RelationshipStateChangedEvent(campaignId, payloadOf('The seer trusts the oracle.', 2)),
      new RelationshipStateChangedEvent(campaignId, payloadOf('The trust deepens.', null))
    ]);
  });

  it('logs and publishes nothing when the kind is unknown', async () => {
    const fixture = await openWithNpcs();
    const logged = fixture.eventLog.listRecent(fixture.sessionId, 100).length;

    await expect(
      fixture.commandBus.execute(
        new UpsertRelationshipStateCommand(fixture.session, {
          kind: 'rivalry',
          source: { kind: 'npc', id: 'seer' },
          target: { kind: 'npc', id: 'oracle' },
          summary: 'Unknown kind.'
        })
      )
    ).rejects.toThrow('Unknown relationship kind: rivalry');
    expect(fixture.eventLog.listRecent(fixture.sessionId, 100)).toHaveLength(logged);
    expect(fixture.published).toEqual([]);
  });
});
