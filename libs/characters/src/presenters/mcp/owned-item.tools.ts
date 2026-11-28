import * as z from 'zod';
import { promiseTry } from '@storywarden/shared/util';
import type { CharacterScope } from '../../application/characters/character-scope';
import type { OwnedRuntimeCollectionsService } from '../../application/owned-collections/owned-runtime-collections.service';
import type { CharactersSessionContext } from '../../application/characters-context.types';
import type { EventLogRepository } from '@storywarden/audit';
import type { TransactionRunner } from '@storywarden/core/database';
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
import { assertScopedCollectionOwner } from './runtime-subjects';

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
 * What the owned item tools use: the session of each call, the character scope an owner must be
 * in, the event log, the owned runtime collections, and the character projection refresh that
 * runs after each mutation.
 */
export type OwnedItemToolsDeps = CharacterProjectionRefresh & {
  /** The session the tools serve, with the turn in progress at the moment of the call. */
  session: () => CharactersSessionContext;
  characterScope: Pick<CharacterScope, 'require'>;
  transaction: TransactionRunner;
  eventLog: Pick<EventLogRepository, 'append'>;
  ownedRuntimeCollections: Pick<
    OwnedRuntimeCollectionsService,
    'listOwnedItems' | 'grantItem' | 'getOwnedItem' | 'setItemLocation'
  >;
};

/** The tools for the owned item instances of a character in the campaign. */
export class OwnedItemTools {
  constructor(private readonly deps: OwnedItemToolsDeps) {}

  @Tool({
    name: 'list_owned_items',
    description: 'List canonical owned item instances for one runtime subject.',
    input: listOwnedItemsInput,
    output: listOwnedItemsOutput
  })
  listOwnedItems({
    owner
  }: z.output<typeof listOwnedItemsInput>): Promise<z.output<typeof listOwnedItemsOutput>> {
    return promiseTry(() => ({
      items: this.deps.ownedRuntimeCollections.listOwnedItems(
        assertScopedCollectionOwner(this.deps.characterScope, this.deps.session(), owner)
      )
    }));
  }

  @Tool({
    name: 'grant_owned_item',
    description: 'Grant a canonical owned item instance to one runtime subject.',
    input: grantOwnedItemInput,
    output: ownedItemInstanceSchema
  })
  grantOwnedItem({
    owner,
    itemRef,
    quantity
  }: z.output<typeof grantOwnedItemInput>): Promise<z.output<typeof ownedItemInstanceSchema>> {
    return promiseTry(() =>
      this.deps.transaction.run(() => {
        const session = this.deps.session();
        const item = this.deps.ownedRuntimeCollections.grantItem({
          owner: assertScopedCollectionOwner(this.deps.characterScope, session, owner),
          itemRef,
          quantity
        });

        this.deps.eventLog.append(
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
        refreshCharacterProjection(this.deps, session, item.owner.id, 'owned_item_granted');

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
  setOwnedItemLocation({
    itemInstanceId,
    location,
    assignmentKey
  }: z.output<typeof setOwnedItemLocationInput>): Promise<
    z.output<typeof ownedItemInstanceSchema>
  > {
    return promiseTry(() =>
      this.deps.transaction.run(() => {
        const session = this.deps.session();
        const existing = this.deps.ownedRuntimeCollections.getOwnedItem(itemInstanceId);

        if (!existing) {
          throw new Error(`Owned item not found: ${itemInstanceId}`);
        }

        assertScopedCollectionOwner(this.deps.characterScope, session, existing.owner);

        const updated = this.deps.ownedRuntimeCollections.setItemLocation(session, {
          itemInstanceId,
          location,
          ...(assignmentKey !== undefined ? { assignmentKey } : {})
        });

        this.deps.eventLog.append(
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
        refreshCharacterProjection(
          this.deps,
          session,
          updated.owner.id,
          'owned_item_location_changed'
        );

        return updated;
      })
    );
  }
}
