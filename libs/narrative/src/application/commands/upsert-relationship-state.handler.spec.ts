import { afterEach, describe, it, vi } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { NarrativeStateResolvedEvent } from '../../domain/events/narrative-state-resolved.event';
import { RelationshipStateChangedEvent } from '../../domain/events/relationship-state-changed.event';
import type { NarrativeDefinitionsDocument } from '../../domain/narrative.types';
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

/**
 * The narrative fixture with the NPCs `seer` and `oracle`, on a module with `definitions`, or, with
 * `null`, on one that defines no narrative kinds, where every kind passes.
 */
async function openWithNpcs(
  definitions: NarrativeDefinitionsDocument | null = toolSpecDefinitions()
) {
  const fixture = await openNarrative(definitions ?? undefined);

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

/** Trust between the seer and the oracle that supersedes the active one, for `reasonCode`. */
function supersedeTrust(fixture: NarrativeFixture, summary: string, reasonCode: string) {
  return fixture.commandBus.execute(
    new UpsertRelationshipStateCommand(fixture.session, {
      kind: 'trust',
      source: { kind: 'npc', id: 'oracle' },
      target: { kind: 'npc', id: 'seer' },
      summary,
      supersedes: { reasonCode }
    })
  );
}

/** The relationships of the fixture's campaign, by id and status. */
function statuses(fixture: NarrativeFixture) {
  return fixture.relationships
    .listByCampaign(fixture.campaignId)
    .map(({ id, status }) => ({ id, status }));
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

  it('supersedes the active relationship with a new one of the same kind and endpoints, which it names as its replacement, in the turn', async () => {
    const fixture = await openWithNpcs();
    const { campaignId, turn } = fixture;
    const old = await upsertTrust(fixture, 'The seer trusts the oracle.', 2);
    fixture.published.splice(0);

    const started = await supersedeTrust(fixture, 'Trust starts over.', 'betrayal');
    const resolvedPayload = {
      stateType: 'relationship' as const,
      stateId: old.id,
      fromStatus: 'active' as const,
      toStatus: 'superseded' as const,
      reasonCode: 'betrayal',
      replacementStateId: started.id,
      visibility: 'public' as const
    };
    const changedPayload = {
      stateId: started.id,
      kind: 'trust',
      source: { kind: 'npc', id: 'oracle' },
      target: { kind: 'npc', id: 'seer' },
      summary: 'Trust starts over.',
      visibility: 'public' as const,
      promotion: 'none' as const,
      status: 'active' as const,
      strengthValue: null,
      rankKey: null
    };

    expect(started.id).not.toBe(old.id);
    expect(started).toMatchObject({
      campaignId,
      kind: 'trust',
      sourceRefId: 'oracle',
      targetRefId: 'seer',
      summary: 'Trust starts over.',
      status: 'active',
      strengthValue: null
    });
    expect(fixture.relationships.get(old.id)).toEqual({
      ...old,
      status: 'superseded',
      updatedAt: expect.any(String)
    });
    expect(statuses(fixture)).toEqual(
      expect.arrayContaining([
        { id: old.id, status: 'superseded' },
        { id: started.id, status: 'active' }
      ])
    );
    expect(statuses(fixture)).toHaveLength(2);
    expect(fixture.eventLog.listRecent(fixture.sessionId, 2).reverse()).toEqual([
      expect.objectContaining({
        kind: 'narrative_state_resolved',
        visibility: 'public',
        turnId: turn.id,
        payload: resolvedPayload
      }),
      expect.objectContaining({
        kind: 'relationship_state_changed',
        visibility: 'public',
        turnId: turn.id,
        payload: changedPayload
      })
    ]);
    expect(fixture.published).toEqual([
      new NarrativeStateResolvedEvent(campaignId, resolvedPayload),
      new RelationshipStateChangedEvent(campaignId, changedPayload)
    ]);
  });

  it('shows the supersession of a hidden relationship, with its replacement, in the owner audit of its turn', async () => {
    const definitions = toolSpecDefinitions();
    const fixture = await openWithNpcs({
      ...definitions,
      relationshipKinds: definitions.relationshipKinds.map((kind) => ({
        ...kind,
        defaultVisibility: 'gm_hidden' as const
      }))
    });
    const old = await upsertTrust(fixture, 'The seer secretly trusts the oracle.');

    const started = await supersedeTrust(fixture, 'The trust turns to doubt.', 'omen');

    expect(fixture.eventLog.listOwnerAuditOfTurn(fixture.sessionId, fixture.turn.id)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'narrative_state_resolved',
          visibility: 'gm_hidden',
          turnId: fixture.turn.id,
          payload: expect.objectContaining({
            stateId: old.id,
            toStatus: 'superseded',
            reasonCode: 'omen',
            replacementStateId: started.id
          })
        }),
        expect.objectContaining({
          kind: 'relationship_state_changed',
          visibility: 'gm_hidden',
          turnId: fixture.turn.id,
          payload: expect.objectContaining({ stateId: started.id })
        })
      ])
    );
  });

  it.each([
    [
      "keeps the old one's visibility and promotion when the request leaves them out",
      {},
      { visibility: 'gm_hidden', promotion: 'gm_context' }
    ],
    [
      'takes the visibility and promotion the request gives',
      { visibility: 'reveal_later', promotion: 'none' },
      { visibility: 'reveal_later', promotion: 'none' }
    ]
  ] as const)(
    'supersedes a hidden, promoted relationship with one that %s',
    async (_case, given, kept) => {
      // A module without narrative definitions, such as srd5e-basic, allows any visibility.
      const fixture = await openWithNpcs(null);
      const pair = {
        kind: 'trust',
        source: { kind: 'npc', id: 'seer' },
        target: { kind: 'npc', id: 'oracle' }
      } as const;
      const old = await fixture.commandBus.execute(
        new UpsertRelationshipStateCommand(fixture.session, {
          ...pair,
          summary: 'The seer secretly trusts the oracle.',
          visibility: 'gm_hidden',
          promotion: 'gm_context'
        })
      );

      const started = await fixture.commandBus.execute(
        new UpsertRelationshipStateCommand(fixture.session, {
          ...pair,
          summary: 'The trust is tested.',
          ...given,
          supersedes: { reasonCode: 'omen' }
        })
      );

      expect(started).toMatchObject({ ...kept, status: 'active' });
      expect(fixture.relationships.get(old.id)).toMatchObject({
        visibility: 'gm_hidden',
        promotion: 'gm_context',
        status: 'superseded'
      });
      expect(fixture.eventLog.listRecent(fixture.sessionId, 2).reverse()).toEqual([
        expect.objectContaining({ kind: 'narrative_state_resolved', visibility: 'gm_hidden' }),
        expect.objectContaining({
          kind: 'relationship_state_changed',
          visibility: kept.visibility,
          payload: expect.objectContaining({ stateId: started.id, ...kept })
        })
      ]);
    }
  );

  it('rolls the supersession back as a whole when the new relationship cannot be added', async () => {
    const fixture = await openWithNpcs();
    const active = await upsertTrust(fixture, 'The seer trusts the oracle.');
    const logged = fixture.eventLog.listRecent(fixture.sessionId, 100).length;
    fixture.published.splice(0);

    // The old relationship is saved as superseded before the new one is added; a failing add
    // must take that save back with it.
    vi.spyOn(fixture.relationships, 'add').mockImplementationOnce(() => {
      throw new Error('disk full');
    });

    await expect(supersedeTrust(fixture, 'Trust starts over.', 'betrayal')).rejects.toThrow(
      'disk full'
    );
    expect(fixture.relationships.listByCampaign(fixture.campaignId)).toEqual([
      fixture.relationships.get(active.id)
    ]);
    expect(fixture.relationships.get(active.id)).toEqual(active);
    expect(fixture.eventLog.listRecent(fixture.sessionId, 100)).toHaveLength(logged);
    expect(fixture.published).toEqual([]);
  });

  it.each([
    ['there is none', false],
    ['the one there was is retired', true]
  ] as const)(
    'refuses to supersede when no relationship with the kind and endpoints is active, as %s, and writes nothing',
    async (_case, retireFirst) => {
      const fixture = await openWithNpcs();

      if (retireFirst) {
        const retired = await upsertTrust(fixture, 'The seer trusts the oracle.');

        await fixture.commandBus.execute(
          new ResolveNarrativeStateCommand(fixture.session, {
            stateType: 'relationship',
            stateId: retired.id,
            terminalStatus: 'retired',
            reasonCode: 'drifted_apart'
          })
        );
      }

      const relationships = fixture.relationships.listByCampaign(fixture.campaignId);
      const logged = fixture.eventLog.listRecent(fixture.sessionId, 100).length;
      fixture.published.splice(0);

      await expect(supersedeTrust(fixture, 'Trust starts over.', 'betrayal')).rejects.toThrow(
        'Narrative relationship to supersede not found: no active trust between npc:oracle and npc:seer'
      );
      expect(fixture.relationships.listByCampaign(fixture.campaignId)).toEqual(relationships);
      expect(fixture.eventLog.listRecent(fixture.sessionId, 100)).toHaveLength(logged);
      expect(fixture.published).toEqual([]);
    }
  );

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
