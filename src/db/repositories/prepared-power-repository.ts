import { z } from 'zod';
import type { PackScopedRef } from '../../capabilities/types.js';
import { runtimeSubjectKindSchema, type RuntimeSubjectRef } from '../../runtime-subjects/types.js';
import type { GameDb } from '../database.js';
import type { PreparedPowerState } from '../../owned-runtime-collections/types.js';
import { prepareRowQuery } from '../row-query.js';

const preparedPowerRowSchema = z.object({
  ownerKind: runtimeSubjectKindSchema,
  ownerId: z.string(),
  powerRefKind: z.string(),
  powerRefId: z.string(),
  preparedAt: z.string()
});

type PreparedPowerSqlRow = z.infer<typeof preparedPowerRowSchema>;

export type PreparedPowerRepository = {
  create(input: { owner: RuntimeSubjectRef; powerRef: PackScopedRef }): PreparedPowerState;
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
  const selectOne = prepareRowQuery(db, {
    label: 'prepared power',
    row: preparedPowerRowSchema,
    sql: `SELECT
             owner_kind AS ownerKind,
             owner_id AS ownerId,
             power_ref_kind AS powerRefKind,
             power_ref_id AS powerRefId,
             prepared_at AS preparedAt
           FROM prepared_power_states
           WHERE owner_kind = ? AND owner_id = ? AND power_ref_kind = ? AND power_ref_id = ?`
  });
  const selectByOwner = prepareRowQuery(db, {
    label: 'prepared power',
    row: preparedPowerRowSchema,
    sql: `SELECT
             owner_kind AS ownerKind,
             owner_id AS ownerId,
             power_ref_kind AS powerRefKind,
             power_ref_id AS powerRefId,
             prepared_at AS preparedAt
           FROM prepared_power_states
           WHERE owner_kind = ? AND owner_id = ?
           ORDER BY power_ref_kind, power_ref_id, prepared_at`
  });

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
      const row = selectOne.get(owner.kind, owner.id, powerRef.kind, powerRef.id);

      return row ? hydratePreparedPower(row) : null;
    },
    listByOwner(owner) {
      return selectByOwner.all(owner.kind, owner.id).map(hydratePreparedPower);
    },
    delete(owner, powerRef) {
      db.prepare(
        `DELETE FROM prepared_power_states
         WHERE owner_kind = ? AND owner_id = ? AND power_ref_kind = ? AND power_ref_id = ?`
      ).run(owner.kind, owner.id, powerRef.kind, powerRef.id);
    }
  };
}
