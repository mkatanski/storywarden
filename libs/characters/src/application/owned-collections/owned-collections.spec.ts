import { describe, expect, it, vi } from 'vitest';
import type { PackScopedRef } from '@storywarden/shared/domain';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import { drizzleDatabaseOn } from '@storywarden/core/testing';
import { DrizzleCharacterDerivedStateRepository } from '../../infrastructure/persistence/drizzle-character-derived-state.repository';
import { DrizzleCharacterRepository } from '../../infrastructure/persistence/drizzle-character.repository';
import { DrizzleOwnedItemRepository } from '../../infrastructure/persistence/drizzle-owned-item.repository';
import { DrizzlePreparedPowerRepository } from '../../infrastructure/persistence/drizzle-prepared-power.repository';
import { AdvancementDerivedStateService } from '../advancement/advancement-derived-state.service';
import { CharacterScope } from '../characters/character-scope';
import { AdvancementGrantedPowers } from './advancement-granted-powers';
import { OwnedCollectionLegality } from './owned-collection-legality';
import { OwnedCollections } from './owned-collections';
import { DrizzleOwnedCollectionRepository } from '../../infrastructure/persistence/drizzle-owned-collection.repository';
import type { OwnedItemInstance } from '../../domain/owned-collection.types';
import { charactersCampaign } from '../../testing/characters-contexts';
import {
  charactersSystem,
  StaticAdvancementProviders,
  StaticCharacterRulesLookups,
  StaticCharactersSystemSource
} from '../../testing/characters-systems';

const campaign = charactersCampaign('campaign-1');

const characterOwner = {
  kind: 'character',
  id: 'pc_1'
} as const;

type CharacterOwner = {
  kind: 'character';
  id: string;
};

const encounterOwner = {
  kind: 'encounter_entity',
  id: 'wolf_1'
} as const;

function ref(kind: string, id: string): PackScopedRef {
  return { kind, id };
}

function createService(
  options: {
    listGrantedPowerRefs?: (owner: CharacterOwner) => PackScopedRef[];
    validateItemLocation?: (input: {
      owner: CharacterOwner;
      item: OwnedItemInstance;
      location: 'carried' | 'equipped' | 'assigned';
      assignmentKey?: string;
    }) => void;
    validatePreparedPower?: (input: {
      owner: CharacterOwner;
      powerRef: PackScopedRef;
      grantedPowerRefs: PackScopedRef[];
      preparedPowerRefs: PackScopedRef[];
    }) => void;
  } = {}
) {
  const db = createDatabase(':memory:');
  runMigrations(db);
  const drizzle = drizzleDatabaseOn(db);
  const systems = new StaticCharactersSystemSource(charactersSystem());
  const characters = new CharacterScope(new DrizzleCharacterRepository(drizzle));

  const grantedPowers = new AdvancementGrantedPowers(
    new AdvancementDerivedStateService(
      new DrizzleCharacterDerivedStateRepository(drizzle),
      new StaticAdvancementProviders(),
      systems
    )
  );
  const legality = new OwnedCollectionLegality(characters, new StaticCharacterRulesLookups());

  // Grants what `options.listGrantedPowerRefs` lists, whatever the derived state holds, and runs
  // the legality checks `options` gives, allowing everything else.
  vi.spyOn(grantedPowers, 'listGrantedPowerRefs').mockImplementation(
    (_campaign, owner) => options.listGrantedPowerRefs?.(owner) ?? []
  );
  vi.spyOn(legality, 'validateItemLocation').mockImplementation((_campaign, change) => {
    options.validateItemLocation?.(change);
  });
  vi.spyOn(legality, 'validatePreparedPower').mockImplementation((_campaign, preparation) => {
    options.validatePreparedPower?.(preparation);
  });

  const collections = new OwnedCollections(
    new DrizzleOwnedCollectionRepository(drizzle),
    new DrizzleOwnedItemRepository(drizzle),
    new DrizzlePreparedPowerRepository(drizzle),
    grantedPowers,
    legality
  );

  // The collections' reads, and each change narrowed to the stored row it wrote, which is what the
  // cases below check.
  return {
    getOwnedItem: (itemInstanceId: string) => collections.getOwnedItem(itemInstanceId),
    listOwnedItems: (owner: Parameters<OwnedCollections['listOwnedItems']>[0]) =>
      collections.listOwnedItems(owner),
    listPowerState: (...args: Parameters<OwnedCollections['listPowerState']>) =>
      collections.listPowerState(...args),
    listGrantedPowerRefs: (...args: Parameters<OwnedCollections['listGrantedPowerRefs']>) =>
      collections.listGrantedPowerRefs(...args),
    grantItem: (...args: Parameters<OwnedCollections['grantItem']>) =>
      collections.grantItem(...args).item,
    setItemLocation: (...args: Parameters<OwnedCollections['setItemLocation']>) =>
      collections.setItemLocation(...args).item,
    preparePower: (...args: Parameters<OwnedCollections['preparePower']>) =>
      collections.preparePower(...args).prepared,
    unpreparePower: (...args: Parameters<OwnedCollections['unpreparePower']>) => {
      collections.unpreparePower(...args);
    },
    reconcileCharacterCollections: (
      ...args: Parameters<OwnedCollections['reconcileCharacterCollections']>
    ) => collections.reconcileCharacterCollections(...args).reconciliation
  };
}

describe('OwnedCollections', () => {
  it('stores equip state on the canonical item instance row', () => {
    const service = createService();
    const item = service.grantItem({
      owner: characterOwner,
      itemRef: ref('item', 'chain_mail'),
      quantity: 1
    });

    const updated = service.setItemLocation(campaign, {
      itemInstanceId: item.id,
      location: 'equipped',
      assignmentKey: 'armor'
    });

    expect(updated).toMatchObject({
      id: item.id,
      location: 'equipped',
      assignmentKey: 'armor'
    });
    expect(service.listOwnedItems(characterOwner)).toEqual([
      expect.objectContaining({
        id: item.id,
        owner: characterOwner,
        itemRef: ref('item', 'chain_mail'),
        quantity: 1,
        location: 'equipped',
        assignmentKey: 'armor'
      })
    ]);
  });

  it('separates granted access from canonical prepared state', () => {
    const bless = ref('spell', 'bless');
    const cureWounds = ref('spell', 'cure_wounds');
    const service = createService({
      listGrantedPowerRefs: () => [bless, cureWounds]
    });

    expect(service.listPowerState(campaign, characterOwner)).toEqual({
      granted: [
        {
          owner: characterOwner,
          powerRef: bless,
          source: 'lookup'
        },
        {
          owner: characterOwner,
          powerRef: cureWounds,
          source: 'lookup'
        }
      ],
      prepared: []
    });

    service.preparePower(campaign, {
      owner: characterOwner,
      powerRef: bless
    });

    const powerState = service.listPowerState(campaign, characterOwner);

    expect(powerState.granted.map((entry) => entry.powerRef.id)).toEqual(['bless', 'cure_wounds']);
    expect(powerState.prepared.map((entry) => entry.powerRef.id)).toEqual(['bless']);
  });

  it('rejects non-character owners', () => {
    const service = createService({
      listGrantedPowerRefs: () => [ref('spell', 'bless')]
    });

    expect(() =>
      service.grantItem({
        owner: encounterOwner,
        itemRef: ref('item', 'claws'),
        quantity: 1
      })
    ).toThrow('Owned runtime collections only support character owners');
    expect(() => service.listOwnedItems(encounterOwner)).toThrow(
      'Owned runtime collections only support character owners'
    );
    expect(() =>
      service.preparePower(campaign, {
        owner: encounterOwner,
        powerRef: ref('spell', 'bless')
      })
    ).toThrow('Owned runtime collections only support character owners');
  });

  it('rejects preparing powers that are not currently granted', () => {
    const service = createService({
      listGrantedPowerRefs: () => [ref('spell', 'bless')]
    });

    expect(() =>
      service.preparePower(campaign, {
        owner: characterOwner,
        powerRef: ref('spell', 'cure_wounds')
      })
    ).toThrow('Power is not granted: spell:cure_wounds');
  });

  it('rejects illegal live item location mutations before persisting them', () => {
    const service = createService({
      validateItemLocation: ({ location, assignmentKey }) => {
        if (location === 'equipped' && assignmentKey === 'armor') {
          throw new Error('Item cannot be equipped in armor');
        }
      }
    });
    const item = service.grantItem({
      owner: characterOwner,
      itemRef: ref('item', 'chain_mail'),
      quantity: 1
    });

    expect(() =>
      service.setItemLocation(campaign, {
        itemInstanceId: item.id,
        location: 'equipped',
        assignmentKey: 'armor'
      })
    ).toThrow('Item cannot be equipped in armor');
    expect(service.listOwnedItems(characterOwner)).toEqual([
      expect.objectContaining({
        id: item.id,
        location: 'carried'
      })
    ]);
  });

  it('rejects live preparation mutations when module legality blocks the next prepared set', () => {
    const bless = ref('spell', 'bless');
    const cureWounds = ref('spell', 'cure_wounds');
    const service = createService({
      listGrantedPowerRefs: () => [bless, cureWounds],
      validatePreparedPower: ({ preparedPowerRefs, powerRef }) => {
        if (
          preparedPowerRefs.length >= 1 &&
          !preparedPowerRefs.some(
            (candidate) => candidate.kind === powerRef.kind && candidate.id === powerRef.id
          )
        ) {
          throw new Error('Preparation limit reached');
        }
      }
    });

    service.preparePower(campaign, {
      owner: characterOwner,
      powerRef: bless
    });

    expect(() =>
      service.preparePower(campaign, {
        owner: characterOwner,
        powerRef: cureWounds
      })
    ).toThrow('Preparation limit reached');
    expect(service.listPowerState(campaign, characterOwner)).toEqual({
      granted: [
        {
          owner: characterOwner,
          powerRef: bless,
          source: 'lookup'
        },
        {
          owner: characterOwner,
          powerRef: cureWounds,
          source: 'lookup'
        }
      ],
      prepared: [
        expect.objectContaining({
          owner: characterOwner,
          powerRef: bless
        })
      ]
    });
  });

  it('reads prepared powers back in deterministic order for one owner', () => {
    const aid = ref('spell', 'aid');
    const bless = ref('spell', 'bless');
    const service = createService({
      listGrantedPowerRefs: () => [bless, aid]
    });

    service.preparePower(campaign, {
      owner: characterOwner,
      powerRef: bless
    });
    service.preparePower(campaign, {
      owner: characterOwner,
      powerRef: aid
    });

    expect(
      service.listPowerState(campaign, characterOwner).prepared.map((entry) => entry.powerRef.id)
    ).toEqual(['aid', 'bless']);
  });

  it('revalidates equipped items and prepared powers against current legality on reload', () => {
    const bless = ref('spell', 'bless');
    const chainMail = ref('item', 'chain_mail');
    let grantedPowerRefs = [bless];
    const service = createService({
      listGrantedPowerRefs: () => grantedPowerRefs
    });
    const armor = service.grantItem({
      owner: characterOwner,
      itemRef: chainMail,
      quantity: 1
    });

    service.setItemLocation(campaign, {
      itemInstanceId: armor.id,
      location: 'equipped',
      assignmentKey: 'armor'
    });
    service.preparePower(campaign, {
      owner: characterOwner,
      powerRef: bless
    });

    grantedPowerRefs = [];

    expect(
      service.reconcileCharacterCollections({
        owner: characterOwner,
        grantedPowerRefs,
        isItemAssignmentLegal: () => false,
        isPreparationLegal: () => false
      })
    ).toEqual({
      illegalAssignments: [
        {
          itemInstanceId: armor.id,
          fromLocation: 'equipped',
          assignmentKey: 'armor'
        }
      ],
      removedPreparedPowers: [bless]
    });
    expect(service.listOwnedItems(characterOwner)).toEqual([
      expect.objectContaining({
        id: armor.id,
        location: 'carried'
      })
    ]);
    expect(service.listPowerState(campaign, characterOwner)).toEqual({
      granted: [],
      prepared: []
    });
  });
});
