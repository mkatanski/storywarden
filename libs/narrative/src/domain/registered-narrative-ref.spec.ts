import { describe, expect, it } from 'vitest';
import { NarrativeRefRegisteredEvent } from './events/narrative-ref-registered.event';
import { RegisteredNarrativeRef } from './registered-narrative-ref';

function storedRef(status: 'active' | 'retired'): RegisteredNarrativeRef {
  return RegisteredNarrativeRef.restore({
    campaignId: 'campaign-1',
    refKind: 'npc',
    refId: 'seer',
    displayName: 'The Seer',
    status,
    metadataJson: '{"title":"oracle"}'
  });
}

describe('RegisteredNarrativeRef', () => {
  it('registers an active ref, identified by its kind and id, with its metadata as JSON', () => {
    const ref = RegisteredNarrativeRef.register('campaign-1', {
      refKind: 'location',
      refId: 'sanctum',
      displayName: 'Sanctum of Ash',
      metadata: { region: 'north' }
    });

    expect(ref.id).toBe('location:sanctum');
    expect(ref.toData()).toEqual({
      campaignId: 'campaign-1',
      refKind: 'location',
      refId: 'sanctum',
      displayName: 'Sanctum of Ash',
      status: 'active',
      metadataJson: '{"region":"north"}'
    });
    expect(ref.getUncommittedEvents()).toEqual([
      new NarrativeRefRegisteredEvent('campaign-1', {
        refKind: 'location',
        refId: 'sanctum',
        displayName: 'Sanctum of Ash',
        status: 'active',
        metadata: { region: 'north' }
      })
    ]);
  });

  it('refreshes the display name and metadata of an active ref', () => {
    const ref = storedRef('active');

    ref.refresh({ displayName: 'The Old Seer' });

    expect(ref.toData()).toMatchObject({
      displayName: 'The Old Seer',
      status: 'active',
      metadataJson: '{}'
    });
    expect(ref.getUncommittedEvents()).toEqual([
      new NarrativeRefRegisteredEvent('campaign-1', {
        refKind: 'npc',
        refId: 'seer',
        displayName: 'The Old Seer',
        status: 'active',
        metadata: {}
      })
    ]);
  });

  it('refuses to register a retired ref again', () => {
    const ref = storedRef('retired');

    expect(() => {
      ref.refresh({ displayName: 'The Seer returns' });
    }).toThrow('Cannot register narrative ref npc:seer: it is retired');
    expect(ref.status).toBe('retired');
    expect(ref.getUncommittedEvents()).toEqual([]);
  });
});
