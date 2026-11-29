import { afterEach, describe, it, vi } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { closeCharacters, openCharacters } from '../../testing/characters-fixture';
import { seedRuntimeState } from '../../testing/seed-runtime-state';
import { GrantOwnedItemCommand } from './grant-owned-item.command';
import { PreparePowerCommand } from './prepare-power.command';
import { SetOwnedItemLocationCommand } from './set-owned-item-location.command';
import { UnpreparePowerCommand } from './unprepare-power.command';

afterEach(closeCharacters);

const pc1 = { kind: 'character', id: 'pc_1' } as const;
const bless = { kind: 'spell', id: 'bless' };

/** The owned collection commands over seeded runtime state; `pc_1` is granted `bless`. */
async function setup() {
  const seed = seedRuntimeState({ grantedPowerRefs: [bless] });
  const fixture = await openCharacters(seed);
  const countRows = (table: 'owned_item_instances' | 'prepared_power_states') =>
    (seed.db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as { count: number }).count;

  return { ...seed, ...fixture, countRows };
}

describe('owned collection commands', () => {
  it('publishes the collection, then the character and its state, after each change', async () => {
    const { commandBus, session, published } = await setup();

    const item = await commandBus.execute(
      new GrantOwnedItemCommand(session, {
        owner: pc1,
        itemRef: { kind: 'item', id: 'rope' },
        quantity: 1
      })
    );
    await commandBus.execute(
      new SetOwnedItemLocationCommand(session, {
        itemInstanceId: item.id,
        location: 'assigned',
        assignmentKey: 'belt'
      })
    );
    await commandBus.execute(new PreparePowerCommand(session, { owner: pc1, powerRef: bless }));
    await commandBus.execute(new UnpreparePowerCommand(session, { owner: pc1, powerRef: bless }));

    expect(published.map((event) => event.constructor.name)).toEqual([
      'OwnedItemGrantedEvent',
      'ResourceReconciledEvent',
      'CharacterStateReconciledEvent',
      'OwnedItemLocationChangedEvent',
      'ResourceReconciledEvent',
      'CharacterStateReconciledEvent',
      'PowerPreparedEvent',
      'ResourceReconciledEvent',
      'CharacterStateReconciledEvent',
      'PowerUnpreparedEvent',
      'ResourceReconciledEvent',
      'CharacterStateReconciledEvent'
    ]);
  });

  it('refuses a power that is not granted, and writes, logs and publishes nothing', async () => {
    const { commandBus, session, sessionId, eventLog, published, countRows } = await setup();

    await expect(
      commandBus.execute(
        new PreparePowerCommand(session, {
          owner: pc1,
          powerRef: { kind: 'spell', id: 'guidance' }
        })
      )
    ).rejects.toThrow('Power is not granted: spell:guidance');

    expect(countRows('prepared_power_states')).toBe(0);
    expect(eventLog.listRecent(sessionId, 10)).toEqual([]);
    expect(published).toEqual([]);
  });

  it('finds no item of another campaign to move, as for a missing id, and writes, logs and publishes nothing', async () => {
    const { commandBus, session, sessionId, eventLog, published, providers } = await setup();
    const { item } = providers.ownedCollections.grantItem({
      owner: { kind: 'character', id: 'pc_2' },
      itemRef: { kind: 'item', id: 'rope' },
      quantity: 1
    });

    await expect(
      commandBus.execute(
        new SetOwnedItemLocationCommand(session, { itemInstanceId: item.id, location: 'equipped' })
      )
    ).rejects.toThrow(`Owned item not found: ${item.id}`);

    expect(providers.ownedItems.get(item.id)?.location).toBe('carried');
    expect(eventLog.listRecent(sessionId, 10)).toEqual([]);
    expect(published).toEqual([]);
  });

  it('rolls the change back when the projection refresh fails', async () => {
    const { commandBus, session, sessionId, eventLog, published, providers, countRows } =
      await setup();

    vi.spyOn(providers.characterProjections, 'refresh').mockImplementation(() => {
      throw new Error('refresh failed');
    });

    await expect(
      commandBus.execute(
        new GrantOwnedItemCommand(session, {
          owner: pc1,
          itemRef: { kind: 'item', id: 'rope' },
          quantity: 1
        })
      )
    ).rejects.toThrow('refresh failed');

    expect(countRows('owned_item_instances')).toBe(0);
    expect(eventLog.listRecent(sessionId, 10)).toEqual([]);
    expect(published).toEqual([]);
  });
});
