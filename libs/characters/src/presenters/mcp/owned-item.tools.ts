import { Injectable } from '@nestjs/common';
import * as z from 'zod';
import type { SessionContext } from '@storywarden/shared/domain';
import { promiseTry } from '@storywarden/shared/util';
import { CharacterScope } from '../../application/characters/character-scope';
import { CharacterProjections } from '../../application/characters/character-projections';
import { OwnedRuntimeCollectionsService } from '../../application/owned-collections/owned-runtime-collections.service';
import { CharacterReconciliationRecorder } from '../../application/state/character-reconciliation-recorder';
import { EventLogRepository } from '@storywarden/audit';
import { TransactionRunner } from '@storywarden/core/database';
import {
  nonEmptyStringInputSchema,
  packScopedRefInputSchema,
  packScopedRefOutputSchema,
  runtimeSubjectRefInputSchema,
  runtimeSubjectRefOutputSchema,
  Tool
} from '@storywarden/core/mcp';
import {
  refreshCharacterProjection,
  type CharacterProjectionRefresh
} from './character-projection';
import { assertScopedCollectionOwner } from '../../application/runtime-subjects';

const ownedItemLocationSchema = z.enum(['carried', 'equipped', 'assigned']);

const ownedItemInstanceSchema = z.object({
  id: z.string().min(1),
  owner: runtimeSubjectRefOutputSchema,
  itemRef: packScopedRefOutputSchema,
  quantity: z.number().int().min(1),
  location: ownedItemLocationSchema,
  assignmentKey: z.string().min(1).optional(),
  moduleState: z.record(z.string(), z.unknown()),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1)
});

const listOwnedItemsInput = z.object({
  owner: runtimeSubjectRefInputSchema
});

const listOwnedItemsOutput = z.object({
  items: z.array(ownedItemInstanceSchema)
});

const grantOwnedItemInput = z.object({
  owner: runtimeSubjectRefInputSchema,
  itemRef: packScopedRefInputSchema,
  quantity: z.number().int().min(1)
});

const setOwnedItemLocationInput = z.object({
  itemInstanceId: nonEmptyStringInputSchema,
  location: ownedItemLocationSchema,
  assignmentKey: nonEmptyStringInputSchema.optional()
});

/**
 * The tools for the owned item instances of a character in the campaign, whose owner must be in
 * the campaign's character scope. Each mutation is logged and refreshes the character's projection.
 */
@Injectable()
export class OwnedItemTools {
  /** Refreshes a character's projection after each mutation, and records the reconciliation. */
  private readonly projection: CharacterProjectionRefresh;

  constructor(
    private readonly characterScope: CharacterScope,
    private readonly ownedRuntimeCollections: OwnedRuntimeCollectionsService,
    characterProjections: CharacterProjections,
    reconciliationRecorder: CharacterReconciliationRecorder,
    private readonly eventLog: EventLogRepository,
    private readonly transaction: TransactionRunner
  ) {
    this.projection = { characterProjections, reconciliationRecorder };
  }

  @Tool({
    name: 'list_owned_items',
    description: 'List canonical owned item instances for one runtime subject.',
    input: listOwnedItemsInput,
    output: listOwnedItemsOutput
  })
  listOwnedItems(
    { owner }: z.output<typeof listOwnedItemsInput>,
    session: SessionContext
  ): Promise<z.output<typeof listOwnedItemsOutput>> {
    return promiseTry(() => ({
      items: this.ownedRuntimeCollections.listOwnedItems(
        assertScopedCollectionOwner(this.characterScope, session, owner)
      )
    }));
  }

  @Tool({
    name: 'grant_owned_item',
    description: 'Grant a canonical owned item instance to one runtime subject.',
    input: grantOwnedItemInput,
    output: ownedItemInstanceSchema
  })
  grantOwnedItem(
    { owner, itemRef, quantity }: z.output<typeof grantOwnedItemInput>,
    session: SessionContext
  ): Promise<z.output<typeof ownedItemInstanceSchema>> {
    return promiseTry(() =>
      this.transaction.run(() => {
        const item = this.ownedRuntimeCollections.grantItem({
          owner: assertScopedCollectionOwner(this.characterScope, session, owner),
          itemRef,
          quantity
        });

        this.eventLog.append(
          session.sessionId,
          'owned_item_granted',
          {
            itemInstanceId: item.id,
            owner: item.owner,
            itemRef: item.itemRef,
            quantity: item.quantity
          },
          'public',
          session.turn
        );
        refreshCharacterProjection(this.projection, session, item.owner.id);

        return item;
      })
    );
  }

  @Tool({
    name: 'set_owned_item_location',
    description: 'Update the canonical location and assignment for one owned item instance.',
    input: setOwnedItemLocationInput,
    output: ownedItemInstanceSchema
  })
  setOwnedItemLocation(
    { itemInstanceId, location, assignmentKey }: z.output<typeof setOwnedItemLocationInput>,
    session: SessionContext
  ): Promise<z.output<typeof ownedItemInstanceSchema>> {
    return promiseTry(() =>
      this.transaction.run(() => {
        const existing = this.ownedRuntimeCollections.getOwnedItem(itemInstanceId);

        if (!existing) {
          throw new Error(`Owned item not found: ${itemInstanceId}`);
        }

        assertScopedCollectionOwner(this.characterScope, session, existing.owner);

        const updated = this.ownedRuntimeCollections.setItemLocation(session, {
          itemInstanceId,
          location,
          ...(assignmentKey !== undefined ? { assignmentKey } : {})
        });

        this.eventLog.append(
          session.sessionId,
          'owned_item_location_changed',
          {
            itemInstanceId: updated.id,
            owner: updated.owner,
            itemRef: updated.itemRef,
            fromLocation: existing.location,
            toLocation: updated.location,
            ...(existing.assignmentKey ? { fromAssignmentKey: existing.assignmentKey } : {}),
            ...(updated.assignmentKey ? { toAssignmentKey: updated.assignmentKey } : {})
          },
          'public',
          session.turn
        );
        refreshCharacterProjection(this.projection, session, updated.owner.id);

        return updated;
      })
    );
  }
}
