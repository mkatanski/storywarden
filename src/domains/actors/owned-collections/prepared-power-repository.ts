import { z } from 'zod';
import type { PackScopedRef } from '#domains/rules/index.js';
import { runtimeSubjectKindSchema, type RuntimeSubjectRef } from '../runtime-subject.js';
import type { GameDb } from '#infra/db/database.js';
import type { PreparedPowerState } from './types.js';
import { prepareRowQuery, type RowQuery } from '#infra/db/row-query.js';

const preparedPowerRowSchema = z.object({
  ownerKind: runtimeSubjectKindSchema,
  ownerId: z.string(),
  powerRefKind: z.string(),
  powerRefId: z.string(),
  preparedAt: z.string()
});

type PreparedPowerSqlRow = z.infer<typeof preparedPowerRowSchema>;

export type CreatePreparedPowerInput = { owner: RuntimeSubjectRef; powerRef: PackScopedRef };

/** The powers each runtime subject has prepared, one row per owner and power. */
export interface PreparedPowerRepository {
  /** Prepares the power, unless it is prepared already, and returns the stored row. */
  create(input: CreatePreparedPowerInput): PreparedPowerState;
  get(owner: RuntimeSubjectRef, powerRef: PackScopedRef): PreparedPowerState | null;
  /** Ordered by power ref kind, then id. */
  listByOwner(owner: RuntimeSubjectRef): PreparedPowerState[];
  delete(owner: RuntimeSubjectRef, powerRef: PackScopedRef): void;
}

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

export class SqlitePreparedPowerRepository implements PreparedPowerRepository {
  private readonly selectOne: RowQuery<PreparedPowerSqlRow>;
  private readonly selectByOwner: RowQuery<PreparedPowerSqlRow>;

  constructor(private readonly db: GameDb) {
    this.selectOne = prepareRowQuery(db, {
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
    this.selectByOwner = prepareRowQuery(db, {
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
  }

  create(input: CreatePreparedPowerInput): PreparedPowerState {
    this.db
      .prepare(
        `INSERT INTO prepared_power_states (
           owner_kind,
           owner_id,
           power_ref_kind,
           power_ref_id
         ) VALUES (?, ?, ?, ?)
         ON CONFLICT(owner_kind, owner_id, power_ref_kind, power_ref_id) DO NOTHING`
      )
      .run(input.owner.kind, input.owner.id, input.powerRef.kind, input.powerRef.id);

    const row = this.get(input.owner, input.powerRef);

    if (!row) {
      throw new Error(
        `Prepared power not found after create: ${input.owner.kind}:${input.owner.id}:${input.powerRef.kind}:${input.powerRef.id}`
      );
    }

    return row;
  }

  get(owner: RuntimeSubjectRef, powerRef: PackScopedRef): PreparedPowerState | null {
    const row = this.selectOne.get(owner.kind, owner.id, powerRef.kind, powerRef.id);

    return row ? hydratePreparedPower(row) : null;
  }

  listByOwner(owner: RuntimeSubjectRef): PreparedPowerState[] {
    return this.selectByOwner.all(owner.kind, owner.id).map(hydratePreparedPower);
  }

  delete(owner: RuntimeSubjectRef, powerRef: PackScopedRef): void {
    this.db
      .prepare(
        `DELETE FROM prepared_power_states
         WHERE owner_kind = ? AND owner_id = ? AND power_ref_kind = ? AND power_ref_id = ?`
      )
      .run(owner.kind, owner.id, powerRef.kind, powerRef.id);
  }
}

/** Migration wrapper for SW-65: composition and tests still call it. Removed with the other `createX` wrappers. */
export function createPreparedPowerRepository(db: GameDb): PreparedPowerRepository {
  return new SqlitePreparedPowerRepository(db);
}
