import { randomUUID } from 'node:crypto';
import type { PackScopedRef } from '../../capabilities/types.js';
import type { RuntimeSubjectRef } from '../../runtime-subjects/types.js';
import type { GameDb } from '../database.js';
import type {
  OwnedItemInstance,
  OwnedItemLocation
} from '../../owned-runtime-collections/types.js';

type OwnedItemSqlRow = {
  id: string;
  ownerKind: RuntimeSubjectRef['kind'];
  ownerId: string;
  itemRefKind: string;
  itemRefId: string;
  quantity: number;
  location: OwnedItemLocation;
  assignmentKey: string | null;
  moduleStateJson: string;
  createdAt: string;
  updatedAt: string;
};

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
    moduleState: JSON.parse(row.moduleStateJson) as Record<string, unknown>,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}

export function createOwnedItemRepository(db: GameDb): OwnedItemRepository {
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
      const row = db
        .prepare(
          `SELECT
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
        )
        .get(id) as OwnedItemSqlRow | undefined;

      return row ? hydrateOwnedItem(row) : null;
    },
    listByOwner(owner) {
      const rows = db
        .prepare(
          `SELECT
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
        )
        .all(owner.kind, owner.id) as OwnedItemSqlRow[];

      return rows.map(hydrateOwnedItem);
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
