import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { PackScopedRef } from '#domains/rules/index.js';
import { runtimeSubjectKindSchema, type RuntimeSubjectRef } from '../runtime-subject.js';
import type { GameDb } from '#infra/db/database.js';
import {
  ownedItemLocationValues,
  type OwnedItemInstance,
  type OwnedItemLocation
} from './types.js';
import { parseJsonColumn, prepareRowQuery, type RowQuery } from '#infra/db/row-query.js';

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

export type CreateOwnedItemInput = {
  id?: string;
  owner: RuntimeSubjectRef;
  itemRef: PackScopedRef;
  quantity: number;
  location: OwnedItemLocation;
  assignmentKey?: string;
  moduleState?: Record<string, unknown>;
};

export type UpdateOwnedItemLocationInput = {
  id: string;
  location: OwnedItemLocation;
  assignmentKey?: string;
};

/** The item instances each runtime subject owns, with where each one is carried, equipped or assigned. */
export interface OwnedItemRepository {
  /** Inserts the item under `id`, or a new id, and returns the stored row. */
  create(input: CreateOwnedItemInput): OwnedItemInstance;
  get(id: string): OwnedItemInstance | null;
  /** Oldest first. */
  listByOwner(owner: RuntimeSubjectRef): OwnedItemInstance[];
  /** Moves the item. A carried item keeps no assignment key. Returns `null` for an unknown id. */
  updateLocation(input: UpdateOwnedItemLocationInput): OwnedItemInstance | null;
}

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

export class SqliteOwnedItemRepository implements OwnedItemRepository {
  private readonly selectById: RowQuery<OwnedItemSqlRow>;
  private readonly selectByOwner: RowQuery<OwnedItemSqlRow>;

  constructor(private readonly db: GameDb) {
    this.selectById = prepareRowQuery(db, {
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
    this.selectByOwner = prepareRowQuery(db, {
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
  }

  create(input: CreateOwnedItemInput): OwnedItemInstance {
    const id = input.id ?? randomUUID();
    this.db
      .prepare(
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
      )
      .run(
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
  }

  get(id: string): OwnedItemInstance | null {
    const row = this.selectById.get(id);

    return row ? hydrateOwnedItem(row) : null;
  }

  listByOwner(owner: RuntimeSubjectRef): OwnedItemInstance[] {
    return this.selectByOwner.all(owner.kind, owner.id).map(hydrateOwnedItem);
  }

  updateLocation(input: UpdateOwnedItemLocationInput): OwnedItemInstance | null {
    this.db
      .prepare(
        `UPDATE owned_item_instances
         SET location = ?,
             assignment_key = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`
      )
      .run(
        input.location,
        input.location === 'carried' ? null : (input.assignmentKey ?? null),
        input.id
      );

    return this.get(input.id);
  }
}

/** Migration wrapper for SW-65: composition and tests still call it. Removed with the other `createX` wrappers. */
export function createOwnedItemRepository(db: GameDb): OwnedItemRepository {
  return new SqliteOwnedItemRepository(db);
}
