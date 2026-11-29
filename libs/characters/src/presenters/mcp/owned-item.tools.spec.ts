import { afterEach, describe, it, vi } from 'vitest';
import * as z from 'zod';
import { defined, expect, notStubbed } from '@storywarden/shared/testing';
import { createFakeEventLog } from '@storywarden/audit/testing';
import { Character } from '../../domain/character';
import { RuntimeSubjectState } from '../../domain/runtime-subject-state';
import { GrantOwnedItemCommand } from '../../application/commands/grant-owned-item.command';
import { GrantOwnedItemHandler } from '../../application/commands/grant-owned-item.handler';
import { SetOwnedItemLocationHandler } from '../../application/commands/set-owned-item-location.handler';
import { ListOwnedItemsHandler } from '../../application/queries/list-owned-items.handler';
import { OwnedItemGrantedEvent } from '../../domain/events/owned-item-granted.event';
import { OwnedItemLocationChangedEvent } from '../../domain/events/owned-item-location-changed.event';
import { closeCharacters, openCharacters } from '../../testing/characters-fixture';
import { OwnedItemTools } from './owned-item.tools';
import { createToolRegistry } from '@storywarden/core/mcp';
import { seedRuntimeState } from '../../testing/seed-runtime-state';
import { charactersCampaign, charactersSession } from '../../testing/characters-contexts';
import { PassThroughTransactionRunner } from '@storywarden/core/testing';

afterEach(closeCharacters);

const fakeSession = charactersSession(charactersCampaign('campaign-1'), 'session-1');

const ownedItemListSchema = z.object({ items: z.array(z.object({ id: z.string() })) });

const reconciliation = {
  trigger: 'runtime_collection_mutated' as const,
  initializedResources: ['stamina'],
  clampedResources: [],
  maxValueChangedResources: [],
  visibilityChangedResources: []
};

/** The owned item tools over seeded runtime state, through the real handlers. */
async function setupSeeded() {
  const seed = seedRuntimeState();
  const { moduleRef, published } = await openCharacters(seed);

  return {
    ...seed,
    published,
    registry: createToolRegistry([moduleRef.get(OwnedItemTools)], {
      turnContextAvailable: true
    }).forSession(seed.session)
  };
}

/** The owned item tools over handlers whose `execute` throws until a test replaces it. */
async function setupFake() {
  const seed = seedRuntimeState();
  const { moduleRef } = await openCharacters({
    ...seed,
    eventLog: createFakeEventLog(),
    transaction: new PassThroughTransactionRunner()
  });
  const stubs = {
    listOwnedItems: vi
      .spyOn(moduleRef.get(ListOwnedItemsHandler), 'execute')
      .mockImplementation(notStubbed('ListOwnedItemsHandler.execute')),
    grantItem: vi
      .spyOn(moduleRef.get(GrantOwnedItemHandler), 'execute')
      .mockImplementation(notStubbed('GrantOwnedItemHandler.execute')),
    setItemLocation: vi
      .spyOn(moduleRef.get(SetOwnedItemLocationHandler), 'execute')
      .mockImplementation(notStubbed('SetOwnedItemLocationHandler.execute'))
  };

  return {
    stubs,
    registry: createToolRegistry([moduleRef.get(OwnedItemTools)], {
      turnContextAvailable: true
    }).forSession(fakeSession)
  };
}

describe('owned item tools', () => {
  it('registers its tools in declaration order', async () => {
    const { registry } = await setupFake();

    expect(registry.tools.map((tool) => tool.name)).toEqual([
      'list_owned_items',
      'grant_owned_item',
      'set_owned_item_location'
    ]);
  });

  it('grants, relocates, and lists owned items with audit events and projection refreshes', async () => {
    const { registry, eventLog, sessionId, session, characterProjections, characters, published } =
      await setupSeeded();
    const refreshCharacterProjection = vi
      .spyOn(characterProjections, 'refresh')
      .mockImplementation((_campaign, { characterId }) => ({
        reconciliation,
        character: Character.restore(
          defined(characters.get(characterId), 'the refreshed character')
        ),
        state: RuntimeSubjectState.restore({ kind: 'character', id: characterId }, [], [])
      }));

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
      [session, { characterId: 'pc_1', trigger: 'runtime_collection_mutated' }],
      [session, { characterId: 'pc_1', trigger: 'runtime_collection_mutated' }]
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
    expect(published).toEqual([
      new OwnedItemGrantedEvent(
        { kind: 'character', id: 'pc_1' },
        id,
        { kind: 'item', id: 'chain_mail' },
        1
      ),
      new OwnedItemLocationChangedEvent(
        { kind: 'character', id: 'pc_1' },
        id,
        { kind: 'item', id: 'chain_mail' },
        { location: 'carried' },
        { location: 'equipped', assignmentKey: 'armor' }
      )
    ]);
  });

  it('dispatches the grant with the trimmed input', async () => {
    const { registry, stubs } = await setupFake();
    const granted = {
      id: 'item_1',
      owner: { kind: 'character' as const, id: 'pc_1' },
      itemRef: { kind: 'item', id: 'rope' },
      quantity: 2,
      location: 'carried' as const,
      moduleState: {},
      createdAt: '2026-04-22T10:00:00.000Z',
      updatedAt: '2026-04-22T10:00:00.000Z'
    };
    stubs.grantItem.mockResolvedValue(granted);

    await expect(
      registry.execute('grant_owned_item', {
        owner: { kind: 'character', id: ' pc_1 ' },
        itemRef: { kind: 'item', id: ' rope ' },
        quantity: 2
      })
    ).resolves.toEqual(granted);
    expect(stubs.grantItem).toHaveBeenCalledWith(
      new GrantOwnedItemCommand(fakeSession, {
        owner: { kind: 'character', id: 'pc_1' },
        itemRef: { kind: 'item', id: 'rope' },
        quantity: 2
      })
    );
  });

  it('rejects an unknown owned item instance', async () => {
    const { registry } = await setupSeeded();

    await expect(
      registry.execute('set_owned_item_location', {
        itemInstanceId: 'missing',
        location: 'carried'
      })
    ).rejects.toThrow('Owned item not found: missing');
  });

  it("finds no item of another campaign's character, as for a missing id", async () => {
    const { registry, ownedCollections } = await setupSeeded();
    const { item } = ownedCollections.grantItem({
      owner: { kind: 'character', id: 'pc_2' },
      itemRef: { kind: 'item', id: 'rope' },
      quantity: 1
    });

    await expect(
      registry.execute('set_owned_item_location', {
        itemInstanceId: item.id,
        location: 'equipped'
      })
    ).rejects.toThrow(`Owned item not found: ${item.id}`);
  });

  it('rejects a non-positive quantity before dispatching', async () => {
    const { registry, stubs } = await setupFake();

    await expect(
      registry.execute('grant_owned_item', {
        owner: { kind: 'character', id: 'pc_1' },
        itemRef: { kind: 'item', id: 'rope' },
        quantity: 0
      })
    ).rejects.toThrow(/^Input validation error: Invalid arguments for tool grant_owned_item: /);
    expect(stubs.grantItem).not.toHaveBeenCalled();
  });

  it('rejects unknown owner kinds before dispatching', async () => {
    const { registry, stubs } = await setupFake();

    stubs.listOwnedItems.mockResolvedValue([]);

    await expect(
      registry.execute('list_owned_items', { owner: { kind: 'npc', id: 'pc_1' } })
    ).rejects.toThrow(/^Input validation error: Invalid arguments for tool list_owned_items: /);
    expect(stubs.listOwnedItems).not.toHaveBeenCalled();
  });

  it('rejects encounter-entity owners for collections', async () => {
    const { registry } = await setupSeeded();

    await expect(
      registry.execute('list_owned_items', { owner: { kind: 'encounter_entity', id: 'wolf_1' } })
    ).rejects.toThrow('Owned runtime collections only support character owners');
  });

  it('rejects characters outside the campaign scope', async () => {
    const { registry } = await setupSeeded();

    await expect(
      registry.execute('grant_owned_item', {
        owner: { kind: 'character', id: 'pc_2' },
        itemRef: { kind: 'item', id: 'rope' },
        quantity: 1
      })
    ).rejects.toThrow('Character not found: pc_2');
  });
});
