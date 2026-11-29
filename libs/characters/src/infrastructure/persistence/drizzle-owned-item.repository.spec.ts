import { describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import type { RuntimeSubjectRef } from '@storywarden/shared/domain';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import { drizzleDatabaseOn, sqliteError } from '@storywarden/core/testing';
import type { CreateOwnedItemInput } from '../../application/ports/owned-item.repository';
import { DrizzleOwnedItemRepository } from './drizzle-owned-item.repository';

const LONG_AGO = '2000-01-01 00:00:00';
const pc1: RuntimeSubjectRef = { kind: 'character', id: 'pc_1' };

function seedRepository() {
  const db = createDatabase(':memory:');
  runMigrations(db);

  return { db, items: new DrizzleOwnedItemRepository(drizzleDatabaseOn(db)) };
}

function item(overrides: Partial<CreateOwnedItemInput> = {}): CreateOwnedItemInput {
  return {
    owner: pc1,
    itemRef: { kind: 'item', id: 'rope' },
    quantity: 1,
    location: 'carried',
    ...overrides
  };
}

describe('DrizzleOwnedItemRepository', () => {
  it('returns the stored row of a created item, under a new id when none is given', () => {
    const { items } = seedRepository();

    const assigned = items.create(
      item({ id: 'it_1', location: 'assigned', assignmentKey: 'belt', moduleState: { charges: 2 } })
    );
    const carried = items.create(item({ quantity: 3 }));

    expect(assigned).toEqual({
      id: 'it_1',
      owner: pc1,
      itemRef: { kind: 'item', id: 'rope' },
      quantity: 1,
      location: 'assigned',
      assignmentKey: 'belt',
      moduleState: { charges: 2 },
      createdAt: expect.any(String),
      updatedAt: expect.any(String)
    });
    expect(carried).toEqual(
      expect.objectContaining({ id: expect.any(String), quantity: 3, moduleState: {} })
    );
    expect(carried).not.toHaveProperty('assignmentKey');
    expect(items.get(carried.id)).toEqual(carried);
    expect(items.get('missing')).toBeNull();
  });

  it("lists one owner's items oldest first, by id among items created at the same time", () => {
    const { db, items } = seedRepository();
    items.create(item({ id: 'it_b' }));
    items.create(item({ id: 'it_a' }));
    items.create(item({ id: 'it_c' }));
    items.create(item({ id: 'it_other', owner: { kind: 'character', id: 'pc_2' } }));
    db.prepare('UPDATE owned_item_instances SET created_at = ?').run(LONG_AGO);
    db.prepare(
      `UPDATE owned_item_instances SET created_at = '1999-01-01 00:00:00' WHERE id = 'it_c'`
    ).run();

    expect(items.listByOwner(pc1).map((row) => row.id)).toEqual(['it_c', 'it_a', 'it_b']);
  });

  it('moves an item, dropping the assignment key of a carried one', () => {
    const { db, items } = seedRepository();
    items.create(item({ id: 'it_1', location: 'assigned', assignmentKey: 'belt' }));
    db.prepare('UPDATE owned_item_instances SET created_at = ?, updated_at = ?').run(
      LONG_AGO,
      LONG_AGO
    );

    const carried = items.updateLocation({
      id: 'it_1',
      location: 'carried',
      assignmentKey: 'belt'
    });

    expect(carried).toEqual(expect.objectContaining({ location: 'carried' }));
    expect(carried).not.toHaveProperty('assignmentKey');
    expect(carried?.createdAt).toBe(LONG_AGO);
    expect(carried?.updatedAt).not.toBe(LONG_AGO);
    expect(
      items.updateLocation({ id: 'it_1', location: 'assigned', assignmentKey: 'hand' })
    ).toEqual(expect.objectContaining({ location: 'assigned', assignmentKey: 'hand' }));
    expect(items.updateLocation({ id: 'it_1', location: 'equipped' })).not.toHaveProperty(
      'assignmentKey'
    );
    expect(items.updateLocation({ id: 'missing', location: 'carried' })).toBeNull();
  });

  it('keeps the driver error of a quantity the table rejects', () => {
    const { items } = seedRepository();

    expect(() => items.create(item({ quantity: 0 }))).toThrow(
      expect.objectContaining({
        message: "CHECK constraint failed: typeof(quantity) = 'integer' AND quantity >= 1",
        ...sqliteError('SQLITE_CONSTRAINT_CHECK')
      })
    );
  });

  it('names the column and the item when stored module state is not an object', () => {
    const { db, items } = seedRepository();
    items.create(item({ id: 'it_1' }));
    db.prepare(`UPDATE owned_item_instances SET module_state_json = '[]'`).run();

    expect(() => items.get('it_1')).toThrow(
      'Invalid module_state_json stored for owned item it_1: ✖ Invalid input: expected record, received array'
    );
  });
});
