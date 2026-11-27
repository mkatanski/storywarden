import * as z from 'zod';
import { promiseTry } from '#shared/promise-try.js';
import { defineTool, type DefinedTool } from './define-tool.js';
import {
  nonEmptyStringInputSchema,
  packScopedRefInputSchema,
  packScopedRefOutputSchema,
  runtimeSubjectRefInputSchema,
  runtimeSubjectRefOutputSchema
} from './schemas.js';
import { refreshCharacterProjection } from './support/runtime-events.js';
import { assertScopedCollectionOwner } from './support/scope.js';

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

export const ownedItemTools: readonly DefinedTool[] = [
  defineTool({
    name: 'list_owned_items',
    description: 'List canonical owned item instances for one runtime subject.',
    input: z.object({
      owner: runtimeSubjectRefInputSchema
    }),
    output: z.object({
      items: z.array(ownedItemInstanceSchema)
    }),
    handler: ({ owner }, ctx) =>
      promiseTry(() => ({
        items: ctx.ownedRuntimeCollections.listOwnedItems(assertScopedCollectionOwner(ctx, owner))
      }))
  }),
  defineTool({
    name: 'grant_owned_item',
    description: 'Grant a canonical owned item instance to one runtime subject.',
    input: z.object({
      owner: runtimeSubjectRefInputSchema,
      itemRef: packScopedRefInputSchema,
      quantity: z.number().int().min(1)
    }),
    output: ownedItemInstanceSchema,
    handler: ({ owner, itemRef, quantity }, ctx) =>
      promiseTry(() =>
        ctx.transaction(() => {
          const metadata = ctx.getEventMetadata();
          const item = ctx.ownedRuntimeCollections.grantItem({
            owner: assertScopedCollectionOwner(ctx, owner),
            itemRef,
            quantity
          });

          ctx.eventLog.append(
            ctx.sessionId,
            'owned_item_granted',
            {
              itemInstanceId: item.id,
              owner: item.owner,
              itemRef: item.itemRef,
              quantity: item.quantity
            },
            'public',
            metadata
          );
          refreshCharacterProjection(ctx, item.owner.id, 'owned_item_granted');

          return item;
        })
      )
  }),
  defineTool({
    name: 'set_owned_item_location',
    description: 'Update the canonical location and assignment for one owned item instance.',
    input: z.object({
      itemInstanceId: nonEmptyStringInputSchema,
      location: ownedItemLocationSchema,
      assignmentKey: nonEmptyStringInputSchema.optional()
    }),
    output: ownedItemInstanceSchema,
    handler: ({ itemInstanceId, location, assignmentKey }, ctx) =>
      promiseTry(() =>
        ctx.transaction(() => {
          const metadata = ctx.getEventMetadata();
          const existing = ctx.ownedRuntimeCollections.getOwnedItem(itemInstanceId);

          if (!existing) {
            throw new Error(`Owned item not found: ${itemInstanceId}`);
          }

          assertScopedCollectionOwner(ctx, existing.owner);

          const updated = ctx.ownedRuntimeCollections.setItemLocation({
            itemInstanceId,
            location,
            ...(assignmentKey !== undefined ? { assignmentKey } : {})
          });

          ctx.eventLog.append(
            ctx.sessionId,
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
            metadata
          );
          refreshCharacterProjection(ctx, updated.owner.id, 'owned_item_location_changed');

          return updated;
        })
      )
  })
];
