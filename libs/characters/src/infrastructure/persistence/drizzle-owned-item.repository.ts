import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { Injectable } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import { runtimeSubjectKindSchema, type RuntimeSubjectRef } from '@storywarden/shared/domain';
import {
  DrizzleDatabase,
  type DrizzleDb,
  ownedItemInstances,
  parseJsonColumn,
  runStatement,
  selectRow,
  selectRows
} from '@storywarden/core/database';
import {
  ownedItemLocationValues,
  type OwnedItemInstance
} from '../../domain/owned-collection.types';
import {
  OwnedItemRepository,
  type CreateOwnedItemInput,
  type UpdateOwnedItemLocationInput
} from '../../application/ports/owned-item.repository';

const ownedItemRow = {
  label: 'owned item',
  row: z.object({
    id: z.string(),
    ownerKind: runtimeSubjectKindSchema,
    ownerId: z.string(),
    itemRefKind: z.string(),
    itemRefId: z.string(),
    quantity: z.number().int(),
    location: z.enum(ownedItemLocationValues),
    assignmentKey: z.string().nullable(),
    moduleStateJson: z.string(),
    createdAt: z.string(),
    updatedAt: z.string()
  })
};

type OwnedItemSqlRow = z.infer<typeof ownedItemRow.row>;

const OWNED_ITEM_COLUMNS = {
  id: ownedItemInstances.id,
  ownerKind: ownedItemInstances.ownerKind,
  ownerId: ownedItemInstances.ownerId,
  itemRefKind: ownedItemInstances.itemRefKind,
  itemRefId: ownedItemInstances.itemRefId,
  quantity: ownedItemInstances.quantity,
  location: ownedItemInstances.location,
  assignmentKey: ownedItemInstances.assignmentKey,
  moduleStateJson: ownedItemInstances.moduleStateJson,
  createdAt: ownedItemInstances.createdAt,
  updatedAt: ownedItemInstances.updatedAt
};

// Module state belongs to the system module, so only "a JSON object" is checked here.
const storedModuleStateSchema = z.record(z.string(), z.unknown());

function hydrateOwnedItem(row: OwnedItemSqlRow): OwnedItemInstance {
  return {
    id: row.id,
    owner: {
      kind: row.ownerKind,
      id: row.ownerId
    },
    itemRef: {
      kind: row.itemRefKind,
      id: row.itemRefId
    },
    quantity: row.quantity,
    location: row.location,
    ...(row.assignmentKey ? { assignmentKey: row.assignmentKey } : {}),
    moduleState: parseJsonColumn(storedModuleStateSchema, row.moduleStateJson, {
      column: 'module_state_json',
      owner: `owned item ${row.id}`
    }),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}

/** The owned item instances in `owned_item_instances`, on the Drizzle client `DatabaseModule` provides. */
@Injectable()
export class DrizzleOwnedItemRepository extends OwnedItemRepository {
  private readonly db: DrizzleDb;

  constructor(database: DrizzleDatabase) {
    super();
    this.db = database.db;
  }

  override create(input: CreateOwnedItemInput): OwnedItemInstance {
    const id = input.id ?? randomUUID();
    runStatement(
      this.db.insert(ownedItemInstances).values({
        id,
        ownerKind: input.owner.kind,
        ownerId: input.owner.id,
        itemRefKind: input.itemRef.kind,
        itemRefId: input.itemRef.id,
        quantity: input.quantity,
        location: input.location,
        assignmentKey: input.assignmentKey ?? null,
        moduleStateJson: JSON.stringify(input.moduleState ?? {})
      })
    );

    const row = this.get(id);

    if (!row) {
      throw new Error(`Owned item not found after create: ${id}`);
    }

    return row;
  }

  override get(id: string): OwnedItemInstance | null {
    const row = selectRow(
      this.db
        .select(OWNED_ITEM_COLUMNS)
        .from(ownedItemInstances)
        .where(eq(ownedItemInstances.id, id)),
      ownedItemRow
    );

    return row ? hydrateOwnedItem(row) : null;
  }

  override listByOwner(owner: RuntimeSubjectRef): OwnedItemInstance[] {
    return selectRows(
      this.db
        .select(OWNED_ITEM_COLUMNS)
        .from(ownedItemInstances)
        .where(
          and(
            eq(ownedItemInstances.ownerKind, owner.kind),
            eq(ownedItemInstances.ownerId, owner.id)
          )
        )
        .orderBy(ownedItemInstances.createdAt, ownedItemInstances.id),
      ownedItemRow
    ).map(hydrateOwnedItem);
  }

  override updateLocation(input: UpdateOwnedItemLocationInput): OwnedItemInstance | null {
    runStatement(
      this.db
        .update(ownedItemInstances)
        .set({
          location: input.location,
          // A value left `undefined` would drop the column from the update; `null` clears it.
          assignmentKey: input.location === 'carried' ? null : (input.assignmentKey ?? null),
          updatedAt: sql`CURRENT_TIMESTAMP`
        })
        .where(eq(ownedItemInstances.id, input.id))
    );

    return this.get(input.id);
  }
}
