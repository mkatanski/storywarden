import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { PackScopedRef } from '../../capabilities/types.js';
import { runtimeSubjectKindSchema, type RuntimeSubjectRef } from '../../runtime-subjects/types.js';
import type { GameDb } from '../database.js';
import {
  ownedItemLocationValues,
  type OwnedItemInstance,
  type OwnedItemLocation
} from '../../owned-runtime-collections/types.js';
import { parseJsonColumn, prepareRowQuery } from '../row-query.js';

const ownedItemRowSchema = z.object({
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
});

type OwnedItemSqlRow = z.infer<typeof ownedItemRowSchema>;

// Module state belongs to the system module, so only "a JSON object" is checked here.
const storedModuleStateSchema = z.record(z.string(), z.unknown());

export type OwnedItemRepository = {
  create(input: {
    id?: string;
    owner: RuntimeSubjectRef;
    itemRef: PackScopedRef;
    quantity: number;
    location: OwnedItemLocation;
    assignmentKey?: string;
    moduleState?: Record<string, unknown>;
  }): OwnedItemInstance;
  get(id: string): OwnedItemInstance | null;
  listByOwner(owner: RuntimeSubjectRef): OwnedItemInstance[];
  updateLocation(input: {
    id: string;
    location: OwnedItemLocation;
    assignmentKey?: string;
  }): OwnedItemInstance | null;
};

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

export function createOwnedItemRepository(db: GameDb): OwnedItemRepository {
  const selectById = prepareRowQuery(db, {
    label: 'owned item',
    row: ownedItemRowSchema,
    sql: `SELECT
             id,
             owner_kind AS ownerKind,
             owner_id AS ownerId,
             item_ref_kind AS itemRefKind,
             item_ref_id AS itemRefId,
             quantity,
             location,
             assignment_key AS assignmentKey,
             module_state_json AS moduleStateJson,
             created_at AS createdAt,
             updated_at AS updatedAt
           FROM owned_item_instances
           WHERE id = ?`
  });
  const selectByOwner = prepareRowQuery(db, {
    label: 'owned item',
    row: ownedItemRowSchema,
    sql: `SELECT
             id,
             owner_kind AS ownerKind,
             owner_id AS ownerId,
             item_ref_kind AS itemRefKind,
             item_ref_id AS itemRefId,
             quantity,
             location,
             assignment_key AS assignmentKey,
             module_state_json AS moduleStateJson,
             created_at AS createdAt,
             updated_at AS updatedAt
           FROM owned_item_instances
           WHERE owner_kind = ? AND owner_id = ?
           ORDER BY created_at, id`
  });

  return {
    create(input) {
      const id = input.id ?? randomUUID();
      db.prepare(
        `INSERT INTO owned_item_instances (
           id,
           owner_kind,
           owner_id,
           item_ref_kind,
           item_ref_id,
           quantity,
           location,
           assignment_key,
           module_state_json
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        input.owner.kind,
        input.owner.id,
        input.itemRef.kind,
        input.itemRef.id,
        input.quantity,
        input.location,
        input.assignmentKey ?? null,
        JSON.stringify(input.moduleState ?? {})
      );

      const row = this.get(id);

      if (!row) {
        throw new Error(`Owned item not found after create: ${id}`);
      }

      return row;
    },
    get(id) {
      const row = selectById.get(id);

      return row ? hydrateOwnedItem(row) : null;
    },
    listByOwner(owner) {
      return selectByOwner.all(owner.kind, owner.id).map(hydrateOwnedItem);
    },
    updateLocation(input) {
      db.prepare(
        `UPDATE owned_item_instances
         SET location = ?,
             assignment_key = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`
      ).run(
        input.location,
        input.location === 'carried' ? null : (input.assignmentKey ?? null),
        input.id
      );

      return this.get(input.id);
    }
  };
}
