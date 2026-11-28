import { describe, it, vi } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { OwnedCollectionReconciledEvent } from './events/owned-collection-reconciled.event';
import { OwnedItemGrantedEvent } from './events/owned-item-granted.event';
import { OwnedItemLocationChangedEvent } from './events/owned-item-location-changed.event';
import { PowerPreparedEvent } from './events/power-prepared.event';
import { PowerUnpreparedEvent } from './events/power-unprepared.event';
import { InvalidOwnedCollectionChangeError } from './invalid-owned-collection-change.error';
import { OwnedCollection } from './owned-collection';
import type { OwnedItemInstance } from './owned-collection.types';
import { OwnedItemNotFoundError } from './owned-item-not-found.error';
import { ItemLocation } from './value-objects/item-location';

const owner = { kind: 'character', id: 'pc_1' } as const;
const bless = { kind: 'spell', id: 'bless' };
const shield = { kind: 'spell', id: 'shield_of_faith' };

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

  it('moves an item once the legality rule lets it, and refuses an unknown item', () => {
    const owned = collection();
    const assertLegal = vi.fn();

    owned.moveItem('rope', ItemLocation.of('assigned', 'belt'), assertLegal);

    expect(assertLegal).toHaveBeenCalledWith(owned.item('rope').at(ItemLocation.carried()));
    expect(owned.item('rope').location.toData()).toEqual({
      location: 'assigned',
      assignmentKey: 'belt'
    });
    expect(() => {
      owned.moveItem('lantern', ItemLocation.carried(), assertLegal);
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

  it('records no move the legality rule refuses', () => {
    const owned = collection();

    expect(() => {
      owned.moveItem('rope', ItemLocation.of('equipped', 'armor'), () => {
        throw new Error('Illegal item assignment for item:rope_ref at equipped');
      });
    }).toThrow('Illegal item assignment for item:rope_ref at equipped');
    expect(owned.item('rope').location.isCarried).toBe(true);
    expect(owned.getUncommittedEvents()).toEqual([]);
  });

  it('prepares only a granted power, judged with the powers prepared so far', () => {
    const owned = collection();
    const assertLegal = vi.fn();

    owned.preparePower(shield, [bless, shield], assertLegal);
    owned.preparePower(bless, [bless, shield], assertLegal);

    expect(assertLegal.mock.calls).toEqual([[[bless]], [[bless, shield]]]);
    expect(owned.preparedPowers()).toEqual([bless, shield]);
    expect(() => {
      owned.preparePower({ kind: 'spell', id: 'guidance' }, [bless], assertLegal);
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

  it('reconciles illegal assignments back to carried, then unprepares powers no longer granted or legal', () => {
    const owned = OwnedCollection.restore(
      owner,
      [
        stored('rope', 'carried'),
        stored('mail', 'equipped', 'armor'),
        stored('ring', 'assigned', 'hand'),
        stored('cloak', 'equipped')
      ],
      [bless, shield]
    );
    const isItemAssignmentLegal = vi.fn((item: { id: string }) => item.id === 'ring');

    const reconciliation = owned.reconcile({
      grantedPowerRefs: [bless],
      isItemAssignmentLegal,
      isPreparationLegal: () => true
    });

    expect(isItemAssignmentLegal.mock.calls.map(([item]) => item.id)).toEqual([
      'mail',
      'ring',
      'cloak'
    ]);
    expect(reconciliation).toEqual({
      illegalAssignments: [
        { itemInstanceId: 'mail', fromLocation: 'equipped', assignmentKey: 'armor' },
        { itemInstanceId: 'cloak', fromLocation: 'equipped' }
      ],
      removedPreparedPowers: [shield]
    });
    expect(owned.getUncommittedEvents()).toEqual([
      new OwnedItemLocationChangedEvent(
        owner,
        'mail',
        { kind: 'item', id: 'mail_ref' },
        { location: 'equipped', assignmentKey: 'armor' },
        { location: 'carried' }
      ),
      new OwnedItemLocationChangedEvent(
        owner,
        'cloak',
        { kind: 'item', id: 'cloak_ref' },
        { location: 'equipped' },
        { location: 'carried' }
      ),
      new PowerUnpreparedEvent(owner, shield),
      new OwnedCollectionReconciledEvent(owner, reconciliation)
    ]);
  });

  it('unprepares a granted power the legality rule no longer allows', () => {
    const owned = collection();

    expect(
      owned.reconcile({
        grantedPowerRefs: [bless],
        isItemAssignmentLegal: () => true,
        isPreparationLegal: () => false
      }).removedPreparedPowers
    ).toEqual([bless]);
  });
});
