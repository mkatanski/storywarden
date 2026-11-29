import { afterEach, describe, it, vi } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { RelationshipStateChangedEvent } from '../../domain/events/relationship-state-changed.event';
import {
  closeNarrative,
  openNarrative,
  toolSpecDefinitions,
  type NarrativeFixture
} from '../../testing/narrative-fixture';
import { RegisterNarrativeRefCommand } from './register-narrative-ref.command';
import { ResolveNarrativeStateCommand } from './resolve-narrative-state.command';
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

/** Trust between the seer and the oracle, which the `trust` kind stores oracle first. */
function upsertTrust(fixture: NarrativeFixture, summary: string, strengthValue?: number) {
  return fixture.commandBus.execute(
    new UpsertRelationshipStateCommand(fixture.session, {
      kind: 'trust',
      source: { kind: 'npc', id: 'seer' },
      target: { kind: 'npc', id: 'oracle' },
      summary,
      ...(strengthValue === undefined ? {} : { strengthValue })
    })
  );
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

  it.each(['retired', 'superseded'] as const)(
    'adds a new relationship when the one with the same kind and endpoints is %s, and leaves that one as it was',
    async (terminalStatus) => {
      const fixture = await openWithNpcs();
      const { campaignId, session } = fixture;
      const ended = await upsertTrust(fixture, 'The seer trusts the oracle.', 2);

      await fixture.commandBus.execute(
        new ResolveNarrativeStateCommand(session, {
          stateType: 'relationship',
          stateId: ended.id,
          terminalStatus,
          reasonCode: 'broken_oath'
        })
      );
      const endedRow = fixture.relationships.get(ended.id);
      fixture.published.splice(0);

      const started = await upsertTrust(fixture, 'Trust starts over.', 1);
      const updated = await upsertTrust(fixture, 'Trust grows again.', 3);
      const payloadOf = (summary: string, strengthValue: number) => ({
        stateId: started.id,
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

      expect(started.id).not.toBe(ended.id);
      expect(started).toMatchObject({
        campaignId,
        kind: 'trust',
        sourceRefId: 'oracle',
        targetRefId: 'seer',
        summary: 'Trust starts over.',
        status: 'active',
        strengthValue: 1
      });
      expect(updated).toMatchObject({ id: started.id, summary: 'Trust grows again.' });
      expect(fixture.relationships.get(ended.id)).toEqual(endedRow);
      expect(endedRow).toMatchObject({
        status: terminalStatus,
        summary: 'The seer trusts the oracle.'
      });
      expect(
        fixture.relationships.listByCampaign(campaignId).map(({ id, status }) => ({ id, status }))
      ).toEqual(
        expect.arrayContaining([
          { id: ended.id, status: terminalStatus },
          { id: started.id, status: 'active' }
        ])
      );
      expect(fixture.relationships.listByCampaign(campaignId)).toHaveLength(2);
      expect(
        fixture.eventLog
          .listRecent(fixture.sessionId, 2)
          .reverse()
          .map(({ kind, payload }) => ({
            kind,
            payload
          }))
      ).toEqual([
        { kind: 'relationship_state_changed', payload: payloadOf('Trust starts over.', 1) },
        { kind: 'relationship_state_changed', payload: payloadOf('Trust grows again.', 3) }
      ]);
      expect(fixture.published).toEqual([
        new RelationshipStateChangedEvent(campaignId, payloadOf('Trust starts over.', 1)),
        new RelationshipStateChangedEvent(campaignId, payloadOf('Trust grows again.', 3))
      ]);
    }
  );

  it('never stores a second active relationship with the same kind and endpoints', async () => {
    const fixture = await openWithNpcs();
    const active = await upsertTrust(fixture, 'The seer trusts the oracle.');
    const logged = fixture.eventLog.listRecent(fixture.sessionId, 100).length;
    fixture.published.splice(0);

    // The handler's lookup is the first guard and the database's index the second: with a lookup
    // that misses the active relationship, the index refuses the second active row, and the
    // transaction leaves no trace.
    vi.spyOn(fixture.relationships, 'loadActiveByNaturalKey').mockReturnValueOnce(null);

    await expect(upsertTrust(fixture, 'A second trust.')).rejects.toThrow(
      'UNIQUE constraint failed: relationship_states.campaign_id'
    );
    expect(fixture.relationships.listByCampaign(fixture.campaignId)).toEqual([
      expect.objectContaining({ id: active.id, summary: 'The seer trusts the oracle.' })
    ]);
    expect(fixture.eventLog.listRecent(fixture.sessionId, 100)).toHaveLength(logged);
    expect(fixture.published).toEqual([]);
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
