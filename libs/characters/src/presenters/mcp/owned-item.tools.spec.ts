import { describe, it, vi } from 'vitest';
import * as z from 'zod';
import { defined, expect, notStubbed } from '@storywarden/shared/testing';
import { createFakeEventLog } from '@storywarden/audit/testing';
import { OwnedItemTools, type OwnedItemToolsDeps } from './owned-item.tools';
import { createToolRegistry } from '@storywarden/core/mcp';
import { seedRuntimeState } from '../../testing/seed-runtime-state';
import { charactersCampaign, charactersSession } from '../../testing/characters-contexts';
import { PassThroughTransactionRunner } from '@storywarden/core/testing';

const fakeSession = charactersSession(charactersCampaign('campaign-1'), 'session-1');

const ownedItemListSchema = z.object({ items: z.array(z.object({ id: z.string() })) });

const reconciliation = {
  trigger: 'runtime_collection_mutated' as const,
  initializedResources: ['stamina'],
  clampedResources: [],
  maxValueChangedResources: [],
  visibilityChangedResources: []
};

/** The owned item tools over seeded runtime state, with `overrides` replacing some of their deps. */
function setupSeeded(overrides: Partial<OwnedItemToolsDeps> = {}) {
  const seed = seedRuntimeState();
  const tools = new OwnedItemTools({
    session: () => seed.session,
    characterScope: seed.characterScope,
    transaction: seed.transaction,
    eventLog: seed.eventLog,
    ownedRuntimeCollections: seed.ownedRuntimeCollections,
    refreshCharacterProjection: () => null,
    reconciliationRecorder: seed.reconciliationRecorder,
    ...overrides
  });

  return { ...seed, registry: createToolRegistry([tools]) };
}

function fakeOwnedRuntimeCollections(): OwnedItemToolsDeps['ownedRuntimeCollections'] {
  return {
    getOwnedItem: notStubbed('ownedRuntimeCollections.getOwnedItem'),
    grantItem: notStubbed('ownedRuntimeCollections.grantItem'),
    setItemLocation: notStubbed('ownedRuntimeCollections.setItemLocation'),
    listOwnedItems: notStubbed('ownedRuntimeCollections.listOwnedItems')
  };
}

/** The owned item tools over fakes whose every method throws until `overrides` replaces it. */
function setupFake(overrides: Partial<OwnedItemToolsDeps> = {}) {
  const tools = new OwnedItemTools({
    session: () => fakeSession,
    characterScope: { require: notStubbed('characterScope.require') },
    transaction: new PassThroughTransactionRunner(),
    eventLog: createFakeEventLog(),
    ownedRuntimeCollections: fakeOwnedRuntimeCollections(),
    refreshCharacterProjection: notStubbed('refreshCharacterProjection'),
    reconciliationRecorder: { record: notStubbed('reconciliationRecorder.record') },
    ...overrides
  });

  return { registry: createToolRegistry([tools]) };
}

describe('owned item tools', () => {
  it('registers its tools in declaration order', () => {
    const { registry } = setupFake();

    expect(registry.tools.map((tool) => tool.name)).toEqual([
      'list_owned_items',
      'grant_owned_item',
      'set_owned_item_location'
    ]);
  });

  it('grants, relocates, and lists owned items with audit events and projection refreshes', async () => {
    const refreshCharacterProjection = vi.fn(() => reconciliation);
    const { registry, eventLog, sessionId, session } = setupSeeded({ refreshCharacterProjection });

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
      [session, { characterId: 'pc_1', reason: 'owned_item_granted' }],
      [session, { characterId: 'pc_1', reason: 'owned_item_location_changed' }]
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
    const { registry } = setupSeeded();

    await expect(
      registry.execute('set_owned_item_location', {
        itemInstanceId: 'missing',
        location: 'carried'
      })
    ).rejects.toThrow('Owned item not found: missing');
  });

  it('rejects a non-positive quantity before calling the collection service', async () => {
    const grantItem = vi.fn();
    const { registry } = setupFake({
      ownedRuntimeCollections: { ...fakeOwnedRuntimeCollections(), grantItem }
    });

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
    const { registry } = setupFake({
      ownedRuntimeCollections: { ...fakeOwnedRuntimeCollections(), listOwnedItems }
    });

    await expect(
      registry.execute('list_owned_items', { owner: { kind: 'npc', id: 'pc_1' } })
    ).rejects.toThrow(/^Input validation error: Invalid arguments for tool list_owned_items: /);
    expect(listOwnedItems).not.toHaveBeenCalled();
  });

  it('rejects encounter-entity owners for collections', async () => {
    const { registry } = setupSeeded();

    await expect(
      registry.execute('list_owned_items', { owner: { kind: 'encounter_entity', id: 'wolf_1' } })
    ).rejects.toThrow('Owned runtime collections only support character owners');
  });

  it('rejects characters outside the campaign scope', async () => {
    const { registry } = setupSeeded();

    await expect(
      registry.execute('grant_owned_item', {
        owner: { kind: 'character', id: 'pc_2' },
        itemRef: { kind: 'item', id: 'rope' },
        quantity: 1
      })
    ).rejects.toThrow('Character not found: pc_2');
  });
});
