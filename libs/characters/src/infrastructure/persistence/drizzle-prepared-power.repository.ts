import { z } from 'zod';
import { and, eq } from 'drizzle-orm';
import {
  type PackScopedRef,
  runtimeSubjectKindSchema,
  type RuntimeSubjectRef
} from '@storywarden/shared/domain';
import { Injectable } from '@nestjs/common';
import {
  DrizzleDatabase,
  type DrizzleDb,
  preparedPowerStates,
  runStatement,
  selectRow,
  selectRows
} from '@storywarden/core/database';
import type { PreparedPowerState } from '../../domain/owned-collection.types';
import {
  PreparedPowerRepository,
  type CreatePreparedPowerInput
} from '../../application/ports/prepared-power.repository';

const preparedPowerRow = {
  label: 'prepared power',
  row: z.object({
    ownerKind: runtimeSubjectKindSchema,
    ownerId: z.string(),
    powerRefKind: z.string(),
    powerRefId: z.string(),
    preparedAt: z.string()
  })
};

type PreparedPowerSqlRow = z.infer<typeof preparedPowerRow.row>;

const PREPARED_POWER_COLUMNS = {
  ownerKind: preparedPowerStates.ownerKind,
  ownerId: preparedPowerStates.ownerId,
  powerRefKind: preparedPowerStates.powerRefKind,
  powerRefId: preparedPowerStates.powerRefId,
  preparedAt: preparedPowerStates.preparedAt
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

/** The rows of one owner. */
function ofOwner(owner: RuntimeSubjectRef) {
  return and(
    eq(preparedPowerStates.ownerKind, owner.kind),
    eq(preparedPowerStates.ownerId, owner.id)
  );
}

/** The row of one power of one owner. */
function ofPower(owner: RuntimeSubjectRef, powerRef: PackScopedRef) {
  return and(
    ofOwner(owner),
    eq(preparedPowerStates.powerRefKind, powerRef.kind),
    eq(preparedPowerStates.powerRefId, powerRef.id)
  );
}

/** The prepared powers in `prepared_power_states`, on the Drizzle client `DatabaseModule` provides. */
@Injectable()
export class DrizzlePreparedPowerRepository extends PreparedPowerRepository {
  private readonly db: DrizzleDb;

  constructor(database: DrizzleDatabase) {
    super();
    this.db = database.db;
  }

  override create(input: CreatePreparedPowerInput): PreparedPowerState {
    runStatement(
      this.db
        .insert(preparedPowerStates)
        .values({
          ownerKind: input.owner.kind,
          ownerId: input.owner.id,
          powerRefKind: input.powerRef.kind,
          powerRefId: input.powerRef.id
        })
        .onConflictDoNothing({
          target: [
            preparedPowerStates.ownerKind,
            preparedPowerStates.ownerId,
            preparedPowerStates.powerRefKind,
            preparedPowerStates.powerRefId
          ]
        })
    );

    const row = this.get(input.owner, input.powerRef);

    if (!row) {
      throw new Error(
        `Prepared power not found after create: ${input.owner.kind}:${input.owner.id}:${input.powerRef.kind}:${input.powerRef.id}`
      );
    }

    return row;
  }

  override get(owner: RuntimeSubjectRef, powerRef: PackScopedRef): PreparedPowerState | null {
    const row = selectRow(
      this.db
        .select(PREPARED_POWER_COLUMNS)
        .from(preparedPowerStates)
        .where(ofPower(owner, powerRef)),
      preparedPowerRow
    );

    return row ? hydratePreparedPower(row) : null;
  }

  override listByOwner(owner: RuntimeSubjectRef): PreparedPowerState[] {
    return selectRows(
      this.db
        .select(PREPARED_POWER_COLUMNS)
        .from(preparedPowerStates)
        .where(ofOwner(owner))
        .orderBy(
          preparedPowerStates.powerRefKind,
          preparedPowerStates.powerRefId,
          preparedPowerStates.preparedAt
        ),
      preparedPowerRow
    ).map(hydratePreparedPower);
  }

  override delete(owner: RuntimeSubjectRef, powerRef: PackScopedRef): void {
    runStatement(this.db.delete(preparedPowerStates).where(ofPower(owner, powerRef)));
  }
}
