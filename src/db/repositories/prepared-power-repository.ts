import type { PackScopedRef } from '../../capabilities/types.js';
import type { RuntimeSubjectRef } from '../../runtime-subjects/types.js';
import type { GameDb } from '../database.js';
import type { PreparedPowerState } from '../../owned-runtime-collections/types.js';

type PreparedPowerSqlRow = {
  ownerKind: RuntimeSubjectRef['kind'];
  ownerId: string;
  powerRefKind: string;
  powerRefId: string;
  preparedAt: string;
};

export type PreparedPowerRepository = {
  create(input: {
    owner: RuntimeSubjectRef;
    powerRef: PackScopedRef;
  }): PreparedPowerState;
  get(owner: RuntimeSubjectRef, powerRef: PackScopedRef): PreparedPowerState | null;
  listByOwner(owner: RuntimeSubjectRef): PreparedPowerState[];
  delete(owner: RuntimeSubjectRef, powerRef: PackScopedRef): void;
};

function hydratePreparedPower(row: PreparedPowerSqlRow): PreparedPowerState {
  return {
    owner: {
      kind: row.ownerKind,
      id: row.ownerId
    },
    powerRef: {
      kind: row.powerRefKind,
      id: row.powerRefId
    },
    preparedAt: row.preparedAt
  };
}

export function createPreparedPowerRepository(db: GameDb): PreparedPowerRepository {
  return {
    create(input) {
      db.prepare(
        `INSERT INTO prepared_power_states (
           owner_kind,
           owner_id,
           power_ref_kind,
           power_ref_id
         ) VALUES (?, ?, ?, ?)
         ON CONFLICT(owner_kind, owner_id, power_ref_kind, power_ref_id) DO NOTHING`
      ).run(input.owner.kind, input.owner.id, input.powerRef.kind, input.powerRef.id);

      const row = this.get(input.owner, input.powerRef);

      if (!row) {
        throw new Error(
          `Prepared power not found after create: ${input.owner.kind}:${input.owner.id}:${input.powerRef.kind}:${input.powerRef.id}`
        );
      }

      return row;
    },
    get(owner, powerRef) {
      const row = db
        .prepare(
          `SELECT
             owner_kind AS ownerKind,
             owner_id AS ownerId,
             power_ref_kind AS powerRefKind,
             power_ref_id AS powerRefId,
             prepared_at AS preparedAt
           FROM prepared_power_states
           WHERE owner_kind = ? AND owner_id = ? AND power_ref_kind = ? AND power_ref_id = ?`
        )
        .get(owner.kind, owner.id, powerRef.kind, powerRef.id) as PreparedPowerSqlRow | undefined;

      return row ? hydratePreparedPower(row) : null;
    },
    listByOwner(owner) {
      const rows = db
        .prepare(
          `SELECT
             owner_kind AS ownerKind,
             owner_id AS ownerId,
             power_ref_kind AS powerRefKind,
             power_ref_id AS powerRefId,
             prepared_at AS preparedAt
           FROM prepared_power_states
           WHERE owner_kind = ? AND owner_id = ?
           ORDER BY power_ref_kind, power_ref_id, prepared_at`
        )
        .all(owner.kind, owner.id) as PreparedPowerSqlRow[];

      return rows.map(hydratePreparedPower);
    },
    delete(owner, powerRef) {
      db.prepare(
        `DELETE FROM prepared_power_states
         WHERE owner_kind = ? AND owner_id = ? AND power_ref_kind = ? AND power_ref_id = ?`
      ).run(owner.kind, owner.id, powerRef.kind, powerRef.id);
    }
  };
}
