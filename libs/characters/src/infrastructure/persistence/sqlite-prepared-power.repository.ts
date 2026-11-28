import { z } from 'zod';
import {
  type PackScopedRef,
  runtimeSubjectKindSchema,
  type RuntimeSubjectRef
} from '@storywarden/shared/domain';
import { Injectable } from '@nestjs/common';
import {
  GameDatabase,
  type GameDb,
  prepareRowQuery,
  type RowQuery
} from '@storywarden/core/database';
import type { PreparedPowerState } from '../../domain/owned-collection.types';
import {
  PreparedPowerRepository,
  type CreatePreparedPowerInput
} from '../../application/ports/prepared-power.repository';

const preparedPowerRowSchema = z.object({
  ownerKind: runtimeSubjectKindSchema,
  ownerId: z.string(),
  powerRefKind: z.string(),
  powerRefId: z.string(),
  preparedAt: z.string()
});

type PreparedPowerSqlRow = z.infer<typeof preparedPowerRowSchema>;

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

/** The prepared powers in `prepared_power_states`, on the connection `DatabaseModule` provides. */
@Injectable()
export class SqlitePreparedPowerRepository extends PreparedPowerRepository {
  private readonly db: GameDb;
  private readonly selectOne: RowQuery<PreparedPowerSqlRow>;
  private readonly selectByOwner: RowQuery<PreparedPowerSqlRow>;

  constructor(database: GameDatabase) {
    super();
    this.db = database.connection;
    this.selectOne = prepareRowQuery(this.db, {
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
    this.selectByOwner = prepareRowQuery(this.db, {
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

  override create(input: CreatePreparedPowerInput): PreparedPowerState {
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

  override get(owner: RuntimeSubjectRef, powerRef: PackScopedRef): PreparedPowerState | null {
    const row = this.selectOne.get(owner.kind, owner.id, powerRef.kind, powerRef.id);

    return row ? hydratePreparedPower(row) : null;
  }

  override listByOwner(owner: RuntimeSubjectRef): PreparedPowerState[] {
    return this.selectByOwner.all(owner.kind, owner.id).map(hydratePreparedPower);
  }

  override delete(owner: RuntimeSubjectRef, powerRef: PackScopedRef): void {
    this.db
      .prepare(
        `DELETE FROM prepared_power_states
         WHERE owner_kind = ? AND owner_id = ? AND power_ref_kind = ? AND power_ref_id = ?`
      )
      .run(owner.kind, owner.id, powerRef.kind, powerRef.id);
  }
}
