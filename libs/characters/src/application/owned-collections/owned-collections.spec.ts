import { describe, expect, it, vi } from 'vitest';
import type { PackScopedRef } from '@storywarden/shared/domain';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import { drizzleDatabaseOn } from '@storywarden/core/testing';
import { DrizzleCharacterDerivedStateRepository } from '../../infrastructure/persistence/drizzle-character-derived-state.repository';
import { DrizzleCharacterRepository } from '../../infrastructure/persistence/drizzle-character.repository';
import { DerivedStateCompileError } from '../../domain/derived-state-compile.error';
import type { OwnedCollectionRules } from '../../domain/owned-collection-rules';
import { DrizzleOwnedItemRepository } from '../../infrastructure/persistence/drizzle-owned-item.repository';
import { DrizzlePreparedPowerRepository } from '../../infrastructure/persistence/drizzle-prepared-power.repository';
import { AdvancementDerivedStateService } from '../advancement/advancement-derived-state.service';
import { AdvancementGrantedPowers } from './advancement-granted-powers';
import { CharacterCollectionRules } from './character-collection-rules';
import { OwnedCollections } from './owned-collections';
import { DrizzleOwnedCollectionRepository } from '../../infrastructure/persistence/drizzle-owned-collection.repository';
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
    /** The module's rules for every character; by default the campaign's module sets none. */
    rules?: OwnedCollectionRules;
    /** Why the module's rules cannot be read from a character's stored sheet. */
    rulesFailure?: Error;
  } = {}
) {
  const db = createDatabase(':memory:');
  runMigrations(db);
  const drizzle = drizzleDatabaseOn(db);
  const systems = new StaticCharactersSystemSource(charactersSystem());
  const derivedState = new AdvancementDerivedStateService(
    new DrizzleCharacterDerivedStateRepository(drizzle),
    new StaticAdvancementProviders(),
    systems
  );
  const grantedPowers = new AdvancementGrantedPowers(derivedState);
  const rules = new CharacterCollectionRules(
    new DrizzleCharacterRepository(drizzle),
    derivedState,
    new StaticCharacterRulesLookups()
  );

  // Grants what `options.listGrantedPowerRefs` lists, whatever the derived state holds.
  vi.spyOn(grantedPowers, 'listGrantedPowerRefs').mockImplementation(
    (_campaign, owner) => options.listGrantedPowerRefs?.(owner) ?? []
  );

  if (options.rules) {
    vi.spyOn(rules, 'of').mockReturnValue(options.rules);
    vi.spyOn(rules, 'forSheet').mockReturnValue(options.rules);
  }

  const { rulesFailure } = options;

  if (rulesFailure) {
    vi.spyOn(rules, 'of').mockImplementation(() => {
      throw rulesFailure;
    });
  }

  const collections = new OwnedCollections(
    new DrizzleOwnedCollectionRepository(drizzle),
    new DrizzleOwnedItemRepository(drizzle),
    new DrizzlePreparedPowerRepository(drizzle),
    grantedPowers,
    rules
  );

  // The collections' reads, and each change narrowed to the stored row it wrote, which is what the
  // cases below check.
  return {
    getOwnedItem: (itemInstanceId: string) => collections.getOwnedItem(itemInstanceId),
    listOwnedItems: (owner: Parameters<OwnedCollections['listOwnedItems']>[0]) =>
      collections.listOwnedItems(owner),
    listPowerState: (...args: Parameters<OwnedCollections['listPowerState']>) =>
      collections.listPowerState(...args),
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
      prepared: [],
      preparationRules: []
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

  it('unprepares the powers no longer granted on reload, and leaves the items where they are', () => {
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
      service.reconcileCharacterCollections(campaign, { owner: characterOwner, moduleSheet: {} })
    ).toEqual({
      itemsMovedToCarried: [],
      removedPreparedPowers: [{ powerRef: bless, reason: 'no longer granted' }]
    });
    expect(service.listOwnedItems(characterOwner)).toEqual([
      expect.objectContaining({
        id: armor.id,
        location: 'equipped',
        assignmentKey: 'armor'
      })
    ]);
    expect(service.listPowerState(campaign, characterOwner)).toEqual({
      granted: [],
      prepared: [],
      preparationRules: []
    });
  });

  it("applies the module's rules for the character to moves, preparations and the reconciliation, and states them", () => {
    const bless = ref('spell', 'bless');
    const aid = ref('spell', 'aid');
    const oneOfEach: OwnedCollectionRules = {
      refuseItemPlacement: (item, others) =>
        item.location === 'equipped' && others.some((other) => other.location === 'equipped')
          ? 'one equipped item at a time'
          : null,
      refusePreparation: (_powerRef, others) =>
        others.length > 0 ? 'one prepared power at a time' : null,
      describePreparation: (prepared) => [`${String(prepared.length)} of 1 prepared`]
    };
    const service = createService({ listGrantedPowerRefs: () => [bless, aid], rules: oneOfEach });
    const grant = (id: string) =>
      service.grantItem({ owner: characterOwner, itemRef: ref('item', id), quantity: 1 });
    const mail = grant('chain_mail');
    const shirt = grant('chain_shirt');

    service.setItemLocation(campaign, { itemInstanceId: mail.id, location: 'equipped' });
    expect(() =>
      service.setItemLocation(campaign, { itemInstanceId: shirt.id, location: 'equipped' })
    ).toThrow('Cannot move item:chain_shirt to equipped: one equipped item at a time');
    service.preparePower(campaign, { owner: characterOwner, powerRef: bless });
    expect(() => service.preparePower(campaign, { owner: characterOwner, powerRef: aid })).toThrow(
      'Cannot prepare spell:aid: one prepared power at a time'
    );

    expect(service.listPowerState(campaign, characterOwner).preparationRules).toEqual([
      '1 of 1 prepared'
    ]);
    expect(service.getOwnedItem(shirt.id)?.location).toBe('carried');
    expect(
      service.reconcileCharacterCollections(campaign, { owner: characterOwner, moduleSheet: {} })
    ).toEqual({ itemsMovedToCarried: [], removedPreparedPowers: [] });
  });

  it('lists the powers of a character whose rules cannot be read, marking them unavailable, and refuses its changes', () => {
    const bless = ref('spell', 'bless');
    const failure = new DerivedStateCompileError(
      {
        characterId: 'pc_1',
        characterName: 'Elian',
        providerId: 'srd5e_v1',
        providerVersion: '3'
      },
      new Error(`The module's compendium has no class "Wizard"`)
    );
    const service = createService({ listGrantedPowerRefs: () => [bless], rulesFailure: failure });

    expect(service.listPowerState(campaign, characterOwner)).toEqual({
      granted: [{ owner: characterOwner, powerRef: bless, source: 'lookup' }],
      prepared: [],
      preparationRules: [],
      preparationRulesUnavailable: failure.message
    });
    expect(() =>
      service.preparePower(campaign, { owner: characterOwner, powerRef: bless })
    ).toThrow(failure);
  });
});
