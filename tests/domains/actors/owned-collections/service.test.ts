import { describe, expect, it } from 'vitest';
import type { PackScopedRef } from '#domains/rules/types.js';
import { createDatabase, runMigrations } from '#infra/db/database.js';
import { SqliteOwnedItemRepository } from '#domains/actors/owned-collections/owned-item-repository.js';
import { SqlitePreparedPowerRepository } from '#domains/actors/owned-collections/prepared-power-repository.js';
import { OwnedRuntimeCollectionsService } from '#domains/actors/owned-collections/service.js';
import type { OwnedItemInstance } from '#domains/actors/owned-collections/types.js';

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

  return new OwnedRuntimeCollectionsService({
    ownedItems: new SqliteOwnedItemRepository(db),
    preparedPowers: new SqlitePreparedPowerRepository(db),
    grantedPowers: { listGrantedPowerRefs: options.listGrantedPowerRefs ?? (() => []) },
    legality: {
      validateItemLocation: options.validateItemLocation ?? (() => undefined),
      validatePreparedPower: options.validatePreparedPower ?? (() => undefined)
    }
  });
}

describe('OwnedRuntimeCollectionsService', () => {
  it('stores equip state on the canonical item instance row', () => {
    const service = createService();
    const item = service.grantItem({
      owner: characterOwner,
      itemRef: ref('item', 'chain_mail'),
      quantity: 1
    });

    const updated = service.setItemLocation({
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

    expect(service.listPowerState(characterOwner)).toEqual({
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

    service.preparePower({
      owner: characterOwner,
      powerRef: bless
    });

    const powerState = service.listPowerState(characterOwner);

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
      service.preparePower({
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
      service.preparePower({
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
      service.setItemLocation({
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

    service.preparePower({
      owner: characterOwner,
      powerRef: bless
    });

    expect(() =>
      service.preparePower({
        owner: characterOwner,
        powerRef: cureWounds
      })
    ).toThrow('Preparation limit reached');
    expect(service.listPowerState(characterOwner)).toEqual({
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

    service.preparePower({
      owner: characterOwner,
      powerRef: bless
    });
    service.preparePower({
      owner: characterOwner,
      powerRef: aid
    });

    expect(
      service.listPowerState(characterOwner).prepared.map((entry) => entry.powerRef.id)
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

    service.setItemLocation({
      itemInstanceId: armor.id,
      location: 'equipped',
      assignmentKey: 'armor'
    });
    service.preparePower({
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
    expect(service.listPowerState(characterOwner)).toEqual({
      granted: [],
      prepared: []
    });
  });
});
