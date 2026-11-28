import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { NarrativeRefRegisteredEvent } from '../../domain/events/narrative-ref-registered.event';
import { RegisteredNarrativeRef } from '../../domain/registered-narrative-ref';
import { closeNarrative, openNarrative } from '../../testing/narrative-fixture';
import { RegisterNarrativeRefCommand } from './register-narrative-ref.command';
import { RegisterNarrativeRefHandler } from './register-narrative-ref.handler';

afterEach(closeNarrative);

describe('RegisterNarrativeRefHandler', () => {
  it('registers and then refreshes a ref, logging each in the turn and publishing its event', async () => {
    const fixture = await openNarrative();
    const { campaignId, session, turn } = fixture;

    const registered = await fixture.moduleRef.get(RegisterNarrativeRefHandler).execute(
      new RegisterNarrativeRefCommand(session, {
        refKind: 'npc',
        refId: 'seer',
        displayName: 'The Seer',
        metadata: { title: 'oracle' }
      })
    );
    const refreshed = await fixture.commandBus.execute(
      new RegisterNarrativeRefCommand(session, {
        refKind: 'npc',
        refId: 'seer',
        displayName: 'The Old Seer'
      })
    );

    expect(registered).toMatchObject({
      campaignId,
      refKind: 'npc',
      refId: 'seer',
      displayName: 'The Seer',
      status: 'active',
      metadataJson: '{"title":"oracle"}'
    });
    expect(refreshed).toMatchObject({ displayName: 'The Old Seer', metadataJson: '{}' });
    expect(fixture.eventLog.listRecent(fixture.sessionId, 2).reverse()).toEqual([
      expect.objectContaining({
        kind: 'narrative_ref_registered',
        visibility: 'owner_audit',
        turnId: turn.id,
        policyVersionId: turn.policyVersionId,
        payload: {
          refKind: 'npc',
          refId: 'seer',
          displayName: 'The Seer',
          status: 'active',
          metadata: { title: 'oracle' }
        }
      }),
      expect.objectContaining({
        kind: 'narrative_ref_registered',
        payload: {
          refKind: 'npc',
          refId: 'seer',
          displayName: 'The Old Seer',
          status: 'active',
          metadata: {}
        }
      })
    ]);
    expect(fixture.published).toEqual([
      new NarrativeRefRegisteredEvent(campaignId, {
        refKind: 'npc',
        refId: 'seer',
        displayName: 'The Seer',
        status: 'active',
        metadata: { title: 'oracle' }
      }),
      new NarrativeRefRegisteredEvent(campaignId, {
        refKind: 'npc',
        refId: 'seer',
        displayName: 'The Old Seer',
        status: 'active',
        metadata: {}
      })
    ]);
  });

  it('logs and publishes nothing when the ref is retired', async () => {
    const fixture = await openNarrative();

    fixture.narrativeRefs.save(
      RegisteredNarrativeRef.restore({
        campaignId: fixture.campaignId,
        refKind: 'location',
        refId: 'sanctum',
        displayName: 'Sanctum',
        status: 'retired',
        metadataJson: '{}'
      })
    );

    await expect(
      fixture.commandBus.execute(
        new RegisterNarrativeRefCommand(fixture.session, {
          refKind: 'location',
          refId: 'sanctum',
          displayName: 'Sanctum'
        })
      )
    ).rejects.toThrow('Cannot register narrative ref location:sanctum: it is retired');
    expect(fixture.eventLog.listRecent(fixture.sessionId)).toEqual([]);
    expect(fixture.published).toEqual([]);
  });
});
