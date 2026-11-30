import { describe, expect, it } from 'vitest';
import { NarrativeStatePromotedEvent } from './events/narrative-state-promoted.event';
import { NarrativeStateResolvedEvent } from './events/narrative-state-resolved.event';
import { RelationshipStateChangedEvent } from './events/relationship-state-changed.event';
import { RelationshipKind } from './narrative-kinds';
import { RelationshipState, type RelationshipStateData } from './relationship-state';
import { TypedRef } from './value-objects/typed-ref';

const seer = TypedRef.of({ kind: 'npc', id: 'seer' });
const oracle = TypedRef.of({ kind: 'npc', id: 'oracle' });

const trust = new RelationshipKind('trust', {
  id: 'trust',
  sourceKinds: ['npc'],
  targetKinds: ['npc'],
  directional: false,
  valueMode: 'integer',
  defaultVisibility: 'public',
  allowedVisibilityOverrides: ['gm_hidden']
});

/** A stored relationship of `campaign-1` with `status`, promoted to the GM context. */
function storedRelationship(status: RelationshipStateData['status']): RelationshipState {
  return RelationshipState.restore({
    id: 'rel-1',
    campaignId: 'campaign-1',
    kind: 'trust',
    sourceRefKind: 'npc',
    sourceRefId: 'oracle',
    targetRefKind: 'npc',
    targetRefId: 'seer',
    summary: 'The seer trusts the oracle.',
    visibility: 'public',
    promotion: 'gm_context',
    status,
    strengthValue: 2,
    rankKey: null
  });
}

function changedEvent(
  summary: string,
  status: RelationshipStateData['status'],
  strengthValue: number | null
) {
  return new RelationshipStateChangedEvent('campaign-1', {
    stateId: 'rel-1',
    kind: 'trust',
    source: { kind: 'npc', id: 'oracle' },
    target: { kind: 'npc', id: 'seer' },
    summary,
    visibility: 'public',
    promotion: 'gm_context',
    status,
    strengthValue,
    rankKey: null
  });
}

describe('RelationshipState', () => {
  it('adds an active relationship between endpoints in the order its kind stores them', () => {
    const relationship = RelationshipState.create(
      'rel-1',
      'campaign-1',
      trust,
      trust.endpoints(seer, oracle),
      { summary: 'The seer trusts the oracle.', visibility: 'gm_hidden', strengthValue: 3 }
    );

    expect(relationship.toData()).toEqual({
      id: 'rel-1',
      campaignId: 'campaign-1',
      kind: 'trust',
      sourceRefKind: 'npc',
      sourceRefId: 'oracle',
      targetRefKind: 'npc',
      targetRefId: 'seer',
      summary: 'The seer trusts the oracle.',
      visibility: 'gm_hidden',
      promotion: 'none',
      status: 'active',
      strengthValue: 3,
      rankKey: null
    });
    expect(relationship.getUncommittedEvents()).toEqual([
      new RelationshipStateChangedEvent('campaign-1', {
        stateId: 'rel-1',
        kind: 'trust',
        source: { kind: 'npc', id: 'oracle' },
        target: { kind: 'npc', id: 'seer' },
        summary: 'The seer trusts the oracle.',
        visibility: 'gm_hidden',
        promotion: 'none',
        status: 'active',
        strengthValue: 3,
        rankKey: null
      })
    ]);
  });

  it('refuses a visibility override its kind does not allow', () => {
    expect(() =>
      RelationshipState.create(
        'rel-1',
        'campaign-1',
        trust,
        { source: seer, target: oracle },
        {
          summary: 'Hidden from everyone.',
          visibility: 'owner_audit'
        }
      )
    ).toThrow('Invalid visibility override for kind');
  });

  it('updates the summary and values of an active relationship, clearing a value left out', () => {
    const relationship = storedRelationship('active');

    relationship.update({ summary: 'The seer still trusts the oracle.' });

    expect(relationship.toData()).toMatchObject({
      summary: 'The seer still trusts the oracle.',
      strengthValue: null,
      visibility: 'public',
      promotion: 'gm_context',
      status: 'active'
    });
    expect(relationship.getUncommittedEvents()).toEqual([
      changedEvent('The seer still trusts the oracle.', 'active', null)
    ]);
  });

  it('accepts an update that repeats its visibility and promotion', () => {
    const relationship = storedRelationship('active');

    relationship.update({
      summary: 'Unchanged standing.',
      visibility: 'public',
      promotion: 'gm_context',
      strengthValue: 4
    });

    expect(relationship.getUncommittedEvents()).toEqual([
      changedEvent('Unchanged standing.', 'active', 4)
    ]);
  });

  it.each([
    ['visibility', { visibility: 'gm_hidden' }, 'Cannot change relationship visibility for rel-1'],
    ['promotion', { promotion: 'none' }, 'Cannot change relationship promotion for rel-1']
  ] as const)('refuses an update that changes its %s', (_field, change, message) => {
    const relationship = storedRelationship('active');

    expect(() => {
      relationship.update({ summary: 'Changed.', ...change });
    }).toThrow(message);
    expect(relationship.toData()).toMatchObject({ summary: 'The seer trusts the oracle.' });
    expect(relationship.getUncommittedEvents()).toEqual([]);
  });

  it.each(['retired', 'superseded'] as const)('refuses to update a %s relationship', (status) => {
    const relationship = storedRelationship(status);

    expect(() => {
      relationship.update({ summary: 'Back again.' });
    }).toThrow(`Cannot update relationship rel-1: it is ${status}`);
    expect(relationship.status).toBe(status);
    expect(relationship.getUncommittedEvents()).toEqual([]);
  });

  it('promotes a relationship', () => {
    const relationship = storedRelationship('active');

    relationship.promote('mechanical_candidate');

    expect(relationship.promotion).toBe('mechanical_candidate');
    expect(relationship.getUncommittedEvents()).toEqual([
      new NarrativeStatePromotedEvent('campaign-1', {
        stateType: 'relationship',
        stateId: 'rel-1',
        promotion: 'mechanical_candidate',
        visibility: 'public',
        status: 'active'
      })
    ]);
  });

  it.each(['retired', 'superseded'] as const)('resolves an active relationship as %s', (to) => {
    const relationship = storedRelationship('active');

    relationship.resolve(to, 'drifted apart');

    expect(relationship.status).toBe(to);
    expect(relationship.getUncommittedEvents()).toEqual([
      new NarrativeStateResolvedEvent('campaign-1', {
        stateType: 'relationship',
        stateId: 'rel-1',
        fromStatus: 'active',
        toStatus: to,
        reasonCode: 'drifted apart',
        replacementStateId: undefined,
        visibility: 'public'
      })
    ]);
  });

  it('supersedes itself with a new relationship of its kind and endpoints, which it names as its replacement, with the visibility given and its own promotion left out', () => {
    const relationship = storedRelationship('active');

    const successor = relationship.supersede(
      'rel-2',
      trust,
      trust.endpoints(seer, oracle),
      { summary: 'Trust starts over.', visibility: 'gm_hidden', strengthValue: 1 },
      'betrayal'
    );

    expect(relationship.toData()).toMatchObject({
      status: 'superseded',
      summary: 'The seer trusts the oracle.',
      visibility: 'public',
      promotion: 'gm_context',
      strengthValue: 2
    });
    expect(relationship.getUncommittedEvents()).toEqual([
      new NarrativeStateResolvedEvent('campaign-1', {
        stateType: 'relationship',
        stateId: 'rel-1',
        fromStatus: 'active',
        toStatus: 'superseded',
        reasonCode: 'betrayal',
        replacementStateId: 'rel-2',
        visibility: 'public'
      })
    ]);
    expect(successor.toData()).toEqual({
      id: 'rel-2',
      campaignId: 'campaign-1',
      kind: 'trust',
      sourceRefKind: 'npc',
      sourceRefId: 'oracle',
      targetRefKind: 'npc',
      targetRefId: 'seer',
      summary: 'Trust starts over.',
      visibility: 'gm_hidden',
      promotion: 'gm_context',
      status: 'active',
      strengthValue: 1,
      rankKey: null
    });
    expect(successor.getUncommittedEvents()).toEqual([
      new RelationshipStateChangedEvent('campaign-1', {
        stateId: 'rel-2',
        kind: 'trust',
        source: { kind: 'npc', id: 'oracle' },
        target: { kind: 'npc', id: 'seer' },
        summary: 'Trust starts over.',
        visibility: 'gm_hidden',
        promotion: 'gm_context',
        status: 'active',
        strengthValue: 1,
        rankKey: null
      })
    ]);
  });

  it('gives its successor its own visibility when the change leaves it out, and the promotion the change gives', () => {
    const relationship = RelationshipState.restore({
      ...storedRelationship('active').toData(),
      visibility: 'gm_hidden'
    });

    const successor = relationship.supersede(
      'rel-2',
      trust,
      trust.endpoints(seer, oracle),
      { summary: 'The trust is tested.', promotion: 'none' },
      'omen'
    );

    expect(successor.toData()).toMatchObject({ visibility: 'gm_hidden', promotion: 'none' });
    expect(successor.getUncommittedEvents()).toEqual([
      new RelationshipStateChangedEvent('campaign-1', {
        stateId: 'rel-2',
        kind: 'trust',
        source: { kind: 'npc', id: 'oracle' },
        target: { kind: 'npc', id: 'seer' },
        summary: 'The trust is tested.',
        visibility: 'gm_hidden',
        promotion: 'none',
        status: 'active',
        strengthValue: null,
        rankKey: null
      })
    ]);
    expect(relationship.toData()).toMatchObject({
      visibility: 'gm_hidden',
      promotion: 'gm_context',
      status: 'superseded'
    });
  });

  it.each([
    ['another kind', new RelationshipKind('rivalry', null), trust.endpoints(seer, oracle)],
    ['other endpoints', trust, { source: seer, target: oracle }]
  ] as const)('refuses a successor of %s, and stays active', (_case, kind, endpoints) => {
    const relationship = storedRelationship('active');

    expect(() =>
      relationship.supersede('rel-2', kind, endpoints, { summary: 'Elsewhere.' }, 'moved')
    ).toThrow(
      'Cannot supersede relationship rel-1: its successor must have the same kind and endpoints'
    );
    expect(relationship.status).toBe('active');
    expect(relationship.getUncommittedEvents()).toEqual([]);
  });

  it('refuses a successor its kind does not allow, and stays active', () => {
    const relationship = storedRelationship('active');

    expect(() =>
      relationship.supersede(
        'rel-2',
        trust,
        trust.endpoints(seer, oracle),
        { summary: 'Hidden from everyone.', visibility: 'owner_audit' },
        'betrayal'
      )
    ).toThrow('Invalid visibility override for kind');
    expect(relationship.status).toBe('active');
    expect(relationship.getUncommittedEvents()).toEqual([]);
  });

  it.each(['retired', 'superseded'] as const)(
    'refuses to supersede a %s relationship, or with its own id',
    (status) => {
      const change = { summary: 'Again.' };
      const endpoints = trust.endpoints(seer, oracle);

      expect(() =>
        storedRelationship(status).supersede('rel-2', trust, endpoints, change, 'again')
      ).toThrow(`Cannot resolve relationship rel-1: it is ${status}`);
      expect(() =>
        storedRelationship('active').supersede('rel-1', trust, endpoints, change, 'again')
      ).toThrow('Cannot resolve relationship rel-1: a state cannot replace itself');
    }
  );

  it.each(['resolved', 'closed'] as const)(
    'refuses %s, which relationships do not have',
    (status) => {
      expect(() => {
        storedRelationship('active').resolve(status, 'done');
      }).toThrow('Invalid terminal transition for relationship');
    }
  );

  it.each(['retired', 'superseded'] as const)(
    'refuses to resolve a %s relationship again, or with itself as its replacement',
    (status) => {
      expect(() => {
        storedRelationship(status).resolve('retired', 'again');
      }).toThrow(`Cannot resolve relationship rel-1: it is ${status}`);
      expect(() => {
        storedRelationship('active').resolve('superseded', 'replaced', 'rel-1');
      }).toThrow('Cannot resolve relationship rel-1: a state cannot replace itself');
    }
  );
});
