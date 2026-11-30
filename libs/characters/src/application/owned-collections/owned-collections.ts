import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { CampaignContext, PackScopedRef, RuntimeSubjectRef } from '@storywarden/shared/domain';
import { DerivedStateCompileError } from '../../domain/derived-state-compile.error';
import { InvalidOwnedCollectionChangeError } from '../../domain/invalid-owned-collection-change.error';
import type { OwnedCollection } from '../../domain/owned-collection';
import { OwnedItemNotFoundError } from '../../domain/owned-item-not-found.error';
import type {
  CharacterCollectionsReconciliation,
  CharacterOwnerRef,
  OwnedItemInstance,
  OwnedItemLocation,
  PowerStateView,
  PreparedPowerState
} from '../../domain/owned-collection.types';
import { ItemLocation } from '../../domain/value-objects/item-location';
import { OwnedCollectionRepository } from '../ports/owned-collection.repository';
import { OwnedItemRepository } from '../ports/owned-item.repository';
import { PreparedPowerRepository } from '../ports/prepared-power.repository';
import { AdvancementGrantedPowers } from './advancement-granted-powers';
import { CharacterCollectionRules } from './character-collection-rules';

/** A character whose collection a reload reconciles, with the sheet the reload read. */
export type ReconcileCharacterCollectionsInput = {
  owner: RuntimeSubjectRef;
  moduleSheet: Record<string, unknown>;
};

function assertCharacterOwner(owner: RuntimeSubjectRef): asserts owner is CharacterOwnerRef {
  if (owner.kind !== 'character') {
    throw InvalidOwnedCollectionChangeError.notACharacter();
  }
}

/**
 * Changes a character's `OwnedCollection` inside the caller's transaction (the owned item and power
 * commands, a new character's seeding and a sheet reload): each change loads the collection, runs
 * the aggregate's rule with the granted powers and the pinned module's rules for the character
 * (`CharacterCollectionRules`), saves it and hands it back with the stored rows, and the caller
 * publishes its events once the transaction committed. Only characters own collections; every
 * method refuses any other owner. It also reads the collections for the queries.
 */
@Injectable()
export class OwnedCollections {
  constructor(
    private readonly collections: OwnedCollectionRepository,
    private readonly ownedItems: OwnedItemRepository,
    private readonly preparedPowers: PreparedPowerRepository,
    private readonly grantedPowers: AdvancementGrantedPowers,
    private readonly rules: CharacterCollectionRules
  ) {}

  getOwnedItem(itemInstanceId: string): OwnedItemInstance | null {
    return this.ownedItems.get(itemInstanceId);
  }

  listOwnedItems(owner: RuntimeSubjectRef): OwnedItemInstance[] {
    assertCharacterOwner(owner);
    return this.ownedItems.listByOwner(owner);
  }

  /** The prepared powers, in stored order (by kind, then id). */
  listPreparedPowerRefs(owner: RuntimeSubjectRef): PackScopedRef[] {
    assertCharacterOwner(owner);
    return this.preparedPowers.listByOwner(owner).map((prepared) => prepared.powerRef);
  }

  /**
   * The granted and the prepared powers, and what the module's rules say about preparing them for
   * the character's stored sheet. A read answers for a character whose sheet the provider cannot
   * read, which a session keeps playable (its compile failed at startup): its rules are marked
   * unavailable, with the reason, where a change of its collection fails.
   */
  listPowerState(campaign: CampaignContext, owner: RuntimeSubjectRef): PowerStateView {
    assertCharacterOwner(owner);
    const grantedPowerRefs = this.grantedPowers.listGrantedPowerRefs(campaign, owner);
    const prepared = this.preparedPowers.listByOwner(owner);

    return {
      granted: grantedPowerRefs.map((powerRef) => ({ owner, powerRef, source: 'lookup' })),
      prepared,
      ...this.preparationRulesOf(
        campaign,
        owner,
        prepared.map((power) => power.powerRef)
      )
    };
  }

  /** Grants `quantity` of `itemRef` to the owner as a new carried item instance. */
  grantItem(input: { owner: RuntimeSubjectRef; itemRef: PackScopedRef; quantity: number }): {
    item: OwnedItemInstance;
    collection: OwnedCollection;
  } {
    const { owner } = input;
    assertCharacterOwner(owner);

    const collection = this.collections.load(owner);
    const itemInstanceId = randomUUID();

    collection.grantItem(itemInstanceId, input.itemRef, input.quantity);
    this.collections.save(collection);
    return { item: this.storedItem(itemInstanceId), collection };
  }

  /** Moves the item where the module's rules allow it, and hands back its row before and after. */
  setItemLocation(
    campaign: CampaignContext,
    input: {
      itemInstanceId: string;
      location: OwnedItemLocation;
      assignmentKey?: string;
    }
  ): { before: OwnedItemInstance; item: OwnedItemInstance; collection: OwnedCollection } {
    const { itemInstanceId, location, assignmentKey } = input;
    const before = this.ownedItems.get(itemInstanceId);

    if (!before) {
      throw new OwnedItemNotFoundError(itemInstanceId);
    }

    const { owner } = before;
    assertCharacterOwner(owner);

    const collection = this.collections.load(owner);

    collection.moveItem(
      itemInstanceId,
      ItemLocation.of(location, assignmentKey),
      this.rules.of(campaign, owner)
    );
    this.collections.save(collection);
    return { before, item: this.storedItem(itemInstanceId), collection };
  }

  /** Prepares a power the character's advancement grants and the module's rules allow. */
  preparePower(
    campaign: CampaignContext,
    { owner, powerRef }: { owner: RuntimeSubjectRef; powerRef: PackScopedRef }
  ): { prepared: PreparedPowerState; collection: OwnedCollection } {
    assertCharacterOwner(owner);
    const grantedPowerRefs = this.grantedPowers.listGrantedPowerRefs(campaign, owner);
    const collection = this.collections.load(owner);

    collection.preparePower(powerRef, grantedPowerRefs, this.rules.of(campaign, owner));
    this.collections.save(collection);

    const prepared = this.preparedPowers.get(owner, powerRef);

    if (!prepared) {
      throw new Error(
        `Prepared power not found after create: ${owner.kind}:${owner.id}:${powerRef.kind}:${powerRef.id}`
      );
    }

    return { prepared, collection };
  }

  unpreparePower({ owner, powerRef }: { owner: RuntimeSubjectRef; powerRef: PackScopedRef }): {
    collection: OwnedCollection;
  } {
    assertCharacterOwner(owner);
    const collection = this.collections.load(owner);

    collection.unpreparePower(powerRef);
    this.collections.save(collection);
    return { collection };
  }

  /**
   * Brings the character's collection in line with `moduleSheet`, the sheet a reload read: moves
   * the items the module's rules no longer allow where they are back to carried, and unprepares
   * the powers its advancement no longer grants or the rules no longer allow. It reads the granted
   * powers from the derived state the caller saved for that sheet.
   */
  reconcileCharacterCollections(
    campaign: CampaignContext,
    { owner, moduleSheet }: ReconcileCharacterCollectionsInput
  ): {
    reconciliation: CharacterCollectionsReconciliation;
    collection: OwnedCollection;
  } {
    assertCharacterOwner(owner);
    const collection = this.collections.load(owner);
    const reconciliation = collection.reconcile(
      this.grantedPowers.listGrantedPowerRefs(campaign, owner),
      this.rules.forSheet(campaign, { characterId: owner.id, moduleSheet })
    );

    this.collections.save(collection);
    return { reconciliation, collection };
  }

  /** What the module's rules say about the prepared powers, or why they cannot be read. */
  private preparationRulesOf(
    campaign: CampaignContext,
    owner: CharacterOwnerRef,
    prepared: PackScopedRef[]
  ): Pick<PowerStateView, 'preparationRules' | 'preparationRulesUnavailable'> {
    try {
      return { preparationRules: this.rules.of(campaign, owner).describePreparation(prepared) };
    } catch (error) {
      if (!(error instanceof DerivedStateCompileError)) {
        throw error;
      }

      return { preparationRules: [], preparationRulesUnavailable: error.message };
    }
  }

  /** The item's stored row, read back after a write. */
  private storedItem(itemInstanceId: string): OwnedItemInstance {
    const item = this.ownedItems.get(itemInstanceId);

    if (!item) {
      throw new OwnedItemNotFoundError(itemInstanceId);
    }

    return item;
  }
}
