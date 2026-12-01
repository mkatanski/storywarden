import { describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { OwnedCollectionReconciledEvent } from './events/owned-collection-reconciled.event';
import { OwnedItemGrantedEvent } from './events/owned-item-granted.event';
import { OwnedItemLocationChangedEvent } from './events/owned-item-location-changed.event';
import { PowerPreparedEvent } from './events/power-prepared.event';
import { PowerUnpreparedEvent } from './events/power-unprepared.event';
import { InvalidOwnedCollectionChangeError } from './invalid-owned-collection-change.error';
import { OwnedCollection } from './owned-collection';
import {
  NO_OWNED_COLLECTION_RULES,
  type OwnedCollectionRules,
  type OwnedItemPlacement
} from './owned-collection-rules';
import type { OwnedItemInstance } from './owned-collection.types';
import { OwnedItemNotFoundError } from './owned-item-not-found.error';
import { ItemLocation } from './value-objects/item-location';

const owner = { kind: 'character', id: 'pc_1' } as const;
const bless = { kind: 'spell', id: 'bless' };
const shield = { kind: 'spell', id: 'shield_of_faith' };
const aid = { kind: 'spell', id: 'aid' };
const noRules = NO_OWNED_COLLECTION_RULES;

/**
 * Rules that allow one equipped item of each assignment key, and `limit` prepared powers, and
 * record what each judgement was shown.
 */
function limitRules(limit: number) {
  const judged: Array<{ judged: string; others: string[] }> = [];
  const idOf = (placement: OwnedItemPlacement) => placement.itemRef.id;
  const rules: OwnedCollectionRules = {
    refuseItemPlacement(item, others) {
      judged.push({ judged: idOf(item), others: others.map(idOf) });
      const taken = others.find(
        (other) => other.location === 'equipped' && other.assignmentKey === item.assignmentKey
      );

      return item.location === 'equipped' && taken ? `${idOf(taken)} is equipped there` : null;
    },
    refusePreparation(powerRef, others) {
      judged.push({ judged: powerRef.id, others: others.map((other) => other.id) });

      return others.length >= limit ? `at most ${String(limit)} prepared` : null;
    },
    describePreparation: () => [`at most ${String(limit)} prepared`]
  };

  return { rules, judged };
}

function stored(
  id: string,
  location: OwnedItemInstance['location'],
  assignmentKey?: string
): OwnedItemInstance {
  return {
    id,
    owner,
    itemRef: { kind: 'item', id: `${id}_ref` },
    quantity: 1,
    location,
    ...(assignmentKey ? { assignmentKey } : {}),
    moduleState: {},
    createdAt: '2026-04-22T10:00:00.000Z',
    updatedAt: '2026-04-22T10:00:00.000Z'
  };
}

/** `pc_1`'s collection: a carried rope, an equipped chain mail, and `bless` prepared. */
function collection() {
  return OwnedCollection.restore(
    owner,
    [stored('rope', 'carried'), stored('mail', 'equipped', 'armor')],
    [bless]
  );
}

describe('OwnedCollection', () => {
  it('is named by its character, and restores no events', () => {
    const restored = collection();

    expect(restored.id).toBe('pc_1');
    expect(restored.item('mail').location.toData()).toEqual({
      location: 'equipped',
      assignmentKey: 'armor'
    });
    expect(restored.preparedPowers()).toEqual([bless]);
    expect(restored.getUncommittedEvents()).toEqual([]);
  });

  it('grants a carried item, refusing a quantity that is not a positive whole number', () => {
    const owned = collection();

    owned.grantItem('torch', { kind: 'item', id: 'torch' }, 2);

    expect(owned.item('torch').location.isCarried).toBe(true);
    expect(owned.item('torch').quantity).toBe(2);
    expect(() => {
      owned.grantItem('bad', { kind: 'item', id: 'torch' }, 0);
    }).toThrow(InvalidOwnedCollectionChangeError.quantity().message);
    expect(() => {
      owned.grantItem('bad', { kind: 'item', id: 'torch' }, 1.5);
    }).toThrow('Owned item quantity must be a positive integer');
    expect(owned.getUncommittedEvents()).toEqual([
      new OwnedItemGrantedEvent(owner, 'torch', { kind: 'item', id: 'torch' }, 2)
    ]);
  });

  it('moves an item, and refuses an unknown item', () => {
    const owned = collection();

    owned.moveItem('rope', ItemLocation.of('assigned', 'belt'), noRules);

    expect(owned.item('rope').location.toData()).toEqual({
      location: 'assigned',
      assignmentKey: 'belt'
    });
    expect(() => {
      owned.moveItem('lantern', ItemLocation.carried(), noRules);
    }).toThrow(new OwnedItemNotFoundError('lantern').message);
    expect(owned.getUncommittedEvents()).toEqual([
      new OwnedItemLocationChangedEvent(
        owner,
        'rope',
        { kind: 'item', id: 'rope_ref' },
        { location: 'carried' },
        { location: 'assigned', assignmentKey: 'belt' }
      )
    ]);
  });

  it('prepares only a granted power', () => {
    const owned = collection();

    owned.preparePower(shield, [bless, shield], noRules);
    owned.preparePower(bless, [bless, shield], noRules);

    expect(owned.preparedPowers()).toEqual([bless, shield]);
    expect(() => {
      owned.preparePower({ kind: 'spell', id: 'guidance' }, [bless], noRules);
    }).toThrow('Power is not granted: spell:guidance');
    expect(owned.getUncommittedEvents()).toEqual([
      new PowerPreparedEvent(owner, shield),
      new PowerPreparedEvent(owner, bless)
    ]);
  });

  it('unprepares a power, prepared or not', () => {
    const owned = collection();

    owned.unpreparePower(bless);
    owned.unpreparePower(shield);

    expect(owned.preparedPowers()).toEqual([]);
    expect(owned.getUncommittedEvents()).toEqual([
      new PowerUnpreparedEvent(owner, bless),
      new PowerUnpreparedEvent(owner, shield)
    ]);
  });

  it('moves an item only where the rules allow it next to the other placed items, and always to carried', () => {
    const owned = OwnedCollection.restore(
      owner,
      [stored('mail', 'equipped', 'armor'), stored('shirt', 'carried'), stored('rope', 'carried')],
      []
    );
    const { rules, judged } = limitRules(1);

    expect(() => {
      owned.moveItem('shirt', ItemLocation.of('equipped', 'armor'), rules);
    }).toThrow('Cannot move item:shirt_ref to equipped (armor): mail_ref is equipped there');
    owned.moveItem('rope', ItemLocation.of('equipped', 'belt'), rules);
    owned.moveItem('mail', ItemLocation.carried(), rules);
    owned.moveItem('shirt', ItemLocation.of('equipped', 'armor'), rules);

    // The carried items are not shown, the moved one is judged where it would be, and a move to
    // carried is not judged.
    expect(judged).toEqual([
      { judged: 'shirt_ref', others: ['mail_ref'] },
      { judged: 'rope_ref', others: ['mail_ref'] },
      { judged: 'shirt_ref', others: ['rope_ref'] }
    ]);
    expect(owned.item('shirt').location.toData()).toEqual({
      location: 'equipped',
      assignmentKey: 'armor'
    });
    expect(owned.getUncommittedEvents()).toHaveLength(3);
  });

  it('prepares a granted power only when the rules allow it next to the other prepared powers', () => {
    const owned = OwnedCollection.restore(owner, [], [bless]);
    const { rules, judged } = limitRules(2);

    owned.preparePower(shield, [bless, shield, aid], rules);
    expect(() => {
      owned.preparePower(aid, [bless, shield, aid], rules);
    }).toThrow('Cannot prepare spell:aid: at most 2 prepared');
    // A power prepared already is judged next to the others, not next to itself.
    owned.preparePower(bless, [bless, shield, aid], rules);

    expect(judged).toEqual([
      { judged: 'shield_of_faith', others: ['bless'] },
      { judged: 'aid', others: ['bless', 'shield_of_faith'] },
      { judged: 'bless', others: ['shield_of_faith'] }
    ]);
    expect(owned.preparedPowers()).toEqual([bless, shield]);
    expect(owned.getUncommittedEvents()).toEqual([
      new PowerPreparedEvent(owner, shield),
      new PowerPreparedEvent(owner, bless)
    ]);
  });

  it('reconciles by unpreparing the powers no longer granted, and leaves the items the rules allow where they are', () => {
    const owned = OwnedCollection.restore(
      owner,
      [stored('rope', 'carried'), stored('mail', 'equipped', 'armor')],
      [bless, shield]
    );

    const reconciliation = owned.reconcile([bless], noRules);

    expect(reconciliation).toEqual({
      itemsMovedToCarried: [],
      removedPreparedPowers: [{ powerRef: shield, reason: 'no longer granted' }]
    });
    expect(owned.item('mail').location.toData()).toEqual({
      location: 'equipped',
      assignmentKey: 'armor'
    });
    expect(owned.getUncommittedEvents()).toEqual([
      new PowerUnpreparedEvent(owner, shield),
      new OwnedCollectionReconciledEvent(owner, reconciliation)
    ]);
  });

  it('reconciles against the rules: keeps the first items and powers they allow, in order, and drops the rest', () => {
    const owned = OwnedCollection.restore(
      owner,
      [
        stored('mail', 'equipped', 'armor'),
        stored('rope', 'carried'),
        stored('shirt', 'equipped', 'armor'),
        stored('torch', 'assigned', 'belt')
      ],
      [aid, bless, shield]
    );
    const { rules, judged } = limitRules(1);

    const reconciliation = owned.reconcile([aid, bless, shield], rules);

    expect(reconciliation).toEqual({
      itemsMovedToCarried: [
        {
          itemInstanceId: 'shirt',
          itemRef: { kind: 'item', id: 'shirt_ref' },
          from: { location: 'equipped', assignmentKey: 'armor' },
          reason: 'mail_ref is equipped there'
        }
      ],
      removedPreparedPowers: [
        { powerRef: bless, reason: 'at most 1 prepared' },
        { powerRef: shield, reason: 'at most 1 prepared' }
      ]
    });
    // Each item and power is judged next to the ones kept before it, never next to a dropped one.
    expect(judged).toEqual([
      { judged: 'mail_ref', others: [] },
      { judged: 'shirt_ref', others: ['mail_ref'] },
      { judged: 'torch_ref', others: ['mail_ref'] },
      { judged: 'aid', others: [] },
      { judged: 'bless', others: ['aid'] },
      { judged: 'shield_of_faith', others: ['aid'] }
    ]);
    expect(owned.item('shirt').location.isCarried).toBe(true);
    expect(owned.preparedPowers()).toEqual([aid]);
    expect(owned.getUncommittedEvents()).toEqual([
      new OwnedItemLocationChangedEvent(
        owner,
        'shirt',
        { kind: 'item', id: 'shirt_ref' },
        { location: 'equipped', assignmentKey: 'armor' },
        { location: 'carried' }
      ),
      new PowerUnpreparedEvent(owner, bless),
      new PowerUnpreparedEvent(owner, shield),
      new OwnedCollectionReconciledEvent(owner, reconciliation)
    ]);
  });
});
