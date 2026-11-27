import { describe, it, vi } from 'vitest';
import * as z from 'zod';
import { defined } from '../support/defined.js';
import { expect } from '../support/expect.js';
import { OwnedItemTools } from '#tools/owned-items.js';
import { createToolRegistry } from '#tools/registry.js';
import { createFakeToolContext } from './support/fake-tool-context.js';
import { seedToolContext } from './support/seed-tool-context.js';

const ownedItemListSchema = z.object({ items: z.array(z.object({ id: z.string() })) });

const reconciliation = {
  trigger: 'runtime_collection_mutated' as const,
  initializedResources: ['stamina'],
  clampedResources: [],
  maxValueChangedResources: [],
  visibilityChangedResources: []
};

describe('owned item tools', () => {
  it('registers its tools in declaration order', () => {
    const registry = createToolRegistry([new OwnedItemTools(createFakeToolContext())]);

    expect(registry.tools.map((tool) => tool.name)).toEqual([
      'list_owned_items',
      'grant_owned_item',
      'set_owned_item_location'
    ]);
  });

  it('grants, relocates, and lists owned items with audit events and projection refreshes', async () => {
    const refreshCharacterProjection = vi.fn(() => reconciliation);
    const { ctx, eventLog, sessionId } = seedToolContext({ refreshCharacterProjection });
    const registry = createToolRegistry([new OwnedItemTools(ctx)]);

    const item = await registry.execute('grant_owned_item', {
      owner: { kind: 'character', id: ' pc_1 ' },
      itemRef: { kind: 'item', id: 'chain_mail' },
      quantity: 1
    });

    expect(item).toMatchObject({
      owner: { kind: 'character', id: 'pc_1' },
      itemRef: { kind: 'item', id: 'chain_mail' },
      quantity: 1,
      location: 'carried'
    });

    const listed = ownedItemListSchema.parse(
      await registry.execute('list_owned_items', { owner: { kind: 'character', id: 'pc_1' } })
    );

    expect(listed.items).toHaveLength(1);

    const { id } = defined(listed.items[0], 'owned item');

    await expect(
      registry.execute('set_owned_item_location', {
        itemInstanceId: ` ${id} `,
        location: 'equipped',
        assignmentKey: ' armor '
      })
    ).resolves.toMatchObject({ id, location: 'equipped', assignmentKey: 'armor' });

    expect(refreshCharacterProjection.mock.calls).toEqual([
      [{ characterId: 'pc_1', reason: 'owned_item_granted' }],
      [{ characterId: 'pc_1', reason: 'owned_item_location_changed' }]
    ]);
    expect(eventLog.listRecent(sessionId, 4).map((event) => event.kind)).toEqual([
      'character_state_reconciled',
      'owned_item_location_changed',
      'character_state_reconciled',
      'owned_item_granted'
    ]);
    expect(eventLog.listRecent(sessionId, 2)).toEqual([
      expect.objectContaining({
        kind: 'character_state_reconciled',
        payload: expect.objectContaining({ characterId: 'pc_1', initializedResources: ['stamina'] })
      }),
      expect.objectContaining({
        kind: 'owned_item_location_changed',
        payload: {
          itemInstanceId: id,
          owner: { kind: 'character', id: 'pc_1' },
          itemRef: { kind: 'item', id: 'chain_mail' },
          fromLocation: 'carried',
          toLocation: 'equipped',
          toAssignmentKey: 'armor'
        }
      })
    ]);
  });

  it('rejects an unknown owned item instance', async () => {
    const { ctx } = seedToolContext();
    const registry = createToolRegistry([new OwnedItemTools(ctx)]);

    await expect(
      registry.execute('set_owned_item_location', {
        itemInstanceId: 'missing',
        location: 'carried'
      })
    ).rejects.toThrow('Owned item not found: missing');
  });

  it('rejects a non-positive quantity before calling the collection service', async () => {
    const grantItem = vi.fn();
    const ctx = createFakeToolContext();
    const registry = createToolRegistry([
      new OwnedItemTools({
        ...ctx,
        ownedRuntimeCollections: { ...ctx.ownedRuntimeCollections, grantItem }
      })
    ]);

    await expect(
      registry.execute('grant_owned_item', {
        owner: { kind: 'character', id: 'pc_1' },
        itemRef: { kind: 'item', id: 'rope' },
        quantity: 0
      })
    ).rejects.toThrow(/^Input validation error: Invalid arguments for tool grant_owned_item: /);
    expect(grantItem).not.toHaveBeenCalled();
  });

  it('rejects unknown owner kinds before calling the collection service', async () => {
    const listOwnedItems = vi.fn(() => []);
    const ctx = createFakeToolContext();
    const registry = createToolRegistry([
      new OwnedItemTools({
        ...ctx,
        ownedRuntimeCollections: { ...ctx.ownedRuntimeCollections, listOwnedItems }
      })
    ]);

    await expect(
      registry.execute('list_owned_items', { owner: { kind: 'npc', id: 'pc_1' } })
    ).rejects.toThrow(/^Input validation error: Invalid arguments for tool list_owned_items: /);
    expect(listOwnedItems).not.toHaveBeenCalled();
  });

  it('rejects encounter-entity owners for collections', async () => {
    const { ctx } = seedToolContext();
    const registry = createToolRegistry([new OwnedItemTools(ctx)]);

    await expect(
      registry.execute('list_owned_items', { owner: { kind: 'encounter_entity', id: 'wolf_1' } })
    ).rejects.toThrow('Owned runtime collections only support character owners');
  });

  it('rejects characters outside the campaign scope', async () => {
    const { ctx } = seedToolContext();
    const registry = createToolRegistry([new OwnedItemTools(ctx)]);

    await expect(
      registry.execute('grant_owned_item', {
        owner: { kind: 'character', id: 'pc_2' },
        itemRef: { kind: 'item', id: 'rope' },
        quantity: 1
      })
    ).rejects.toThrow('Character not found: pc_2');
  });
});
