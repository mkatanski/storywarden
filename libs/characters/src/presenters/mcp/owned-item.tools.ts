import { Injectable } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import * as z from 'zod';
import type { SessionContext } from '@storywarden/shared/domain';
import {
  nonEmptyStringInputSchema,
  packScopedRefInputSchema,
  packScopedRefOutputSchema,
  runtimeSubjectRefInputSchema,
  runtimeSubjectRefOutputSchema,
  Tool
} from '@storywarden/core/mcp';
import { GrantOwnedItemCommand } from '../../application/commands/grant-owned-item.command';
import { SetOwnedItemLocationCommand } from '../../application/commands/set-owned-item-location.command';
import { ListOwnedItemsQuery } from '../../application/queries/list-owned-items.query';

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
 * the campaign's character scope. Each mutation is a command that logs it and refreshes the
 * character's projection.
 */
@Injectable()
export class OwnedItemTools {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus
  ) {}

  @Tool({
    name: 'list_owned_items',
    description: 'List canonical owned item instances for one runtime subject.',
    input: listOwnedItemsInput,
    output: listOwnedItemsOutput,
    readOnly: true
  })
  async listOwnedItems(
    { owner }: z.output<typeof listOwnedItemsInput>,
    session: SessionContext
  ): Promise<z.output<typeof listOwnedItemsOutput>> {
    return { items: await this.queryBus.execute(new ListOwnedItemsQuery(session, owner)) };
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
    return this.commandBus.execute(
      new GrantOwnedItemCommand(session, { owner, itemRef, quantity })
    );
  }

  @Tool({
    name: 'set_owned_item_location',
    description:
      "Update the canonical location and assignment for one owned item instance. The pinned module's rules may refuse a placement, such as a second suit of armor; a refusal names the rule it breaks. Moving an item to carried is always allowed.",
    input: setOwnedItemLocationInput,
    output: ownedItemInstanceSchema
  })
  setOwnedItemLocation(
    { itemInstanceId, location, assignmentKey }: z.output<typeof setOwnedItemLocationInput>,
    session: SessionContext
  ): Promise<z.output<typeof ownedItemInstanceSchema>> {
    return this.commandBus.execute(
      new SetOwnedItemLocationCommand(session, {
        itemInstanceId,
        location,
        ...(assignmentKey !== undefined ? { assignmentKey } : {})
      })
    );
  }
}
