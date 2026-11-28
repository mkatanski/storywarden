import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { Injectable } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import type { InstantiatedEncounterEntity } from '../../domain/encounter-entity.types';
import {
  DrizzleDatabase,
  type DrizzleDb,
  instantiatedEncounterEntities,
  parseJsonColumn,
  runStatement,
  selectRow,
  selectRows
} from '@storywarden/core/database';
import {
  EncounterEntityRepository,
  type CreateEncounterEntityInput
} from '../../application/ports/encounter-entity.repository';

const encounterEntityRow = {
  label: 'encounter entity',
  row: z.object({
    id: z.string(),
    encounterId: z.string(),
    blueprintRefKind: z.string(),
    blueprintRefId: z.string(),
    displayName: z.string(),
    summaryJson: z.string(),
    sideKey: z.string().nullable(),
    moduleStateJson: z.string(),
    status: z.enum(['active', 'removed']) satisfies z.ZodType<
      InstantiatedEncounterEntity['status']
    >,
    createdAt: z.string(),
    updatedAt: z.string()
  })
};

type EncounterEntitySqlRow = z.infer<typeof encounterEntityRow.row>;

const ENCOUNTER_ENTITY_COLUMNS = {
  id: instantiatedEncounterEntities.id,
  encounterId: instantiatedEncounterEntities.encounterId,
  blueprintRefKind: instantiatedEncounterEntities.blueprintRefKind,
  blueprintRefId: instantiatedEncounterEntities.blueprintRefId,
  displayName: instantiatedEncounterEntities.displayName,
  summaryJson: instantiatedEncounterEntities.summaryJson,
  sideKey: instantiatedEncounterEntities.sideKey,
  moduleStateJson: instantiatedEncounterEntities.moduleStateJson,
  status: instantiatedEncounterEntities.status,
  createdAt: instantiatedEncounterEntities.createdAt,
  updatedAt: instantiatedEncounterEntities.updatedAt
};

const storedSummarySchema = z.array(z.string());
// Module state belongs to the system module, so only "a JSON object" is checked here.
const storedModuleStateSchema = z.record(z.string(), z.unknown());

function hydrateEncounterEntity(row: EncounterEntitySqlRow): InstantiatedEncounterEntity {
  const owner = `encounter entity ${row.id}`;

  return {
    id: row.id,
    encounterId: row.encounterId,
    blueprintRef: {
      kind: row.blueprintRefKind,
      id: row.blueprintRefId
    },
    displayName: row.displayName,
    summary: parseJsonColumn(storedSummarySchema, row.summaryJson, {
      column: 'summary_json',
      owner
    }),
    ...(row.sideKey ? { sideKey: row.sideKey } : {}),
    moduleState: parseJsonColumn(storedModuleStateSchema, row.moduleStateJson, {
      column: 'module_state_json',
      owner
    }),
    status: row.status,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}

/** The encounter entities in `instantiated_encounter_entities`, on the Drizzle client `DatabaseModule` provides. */
@Injectable()
export class DrizzleEncounterEntityRepository extends EncounterEntityRepository {
  private readonly db: DrizzleDb;

  constructor(database: DrizzleDatabase) {
    super();
    this.db = database.db;
  }

  override create(input: CreateEncounterEntityInput): InstantiatedEncounterEntity {
    const id = input.id ?? randomUUID();
    runStatement(
      this.db.insert(instantiatedEncounterEntities).values({
        id,
        encounterId: input.encounterId,
        blueprintRefKind: input.blueprintRef.kind,
        blueprintRefId: input.blueprintRef.id,
        displayName: input.displayName,
        summaryJson: JSON.stringify(input.summary),
        sideKey: input.sideKey ?? null,
        moduleStateJson: JSON.stringify(input.moduleState ?? {}),
        status: input.status
      })
    );

    const entity = this.get(id);

    if (!entity) {
      throw new Error(`Encounter entity not found after create: ${id}`);
    }

    return entity;
  }

  override get(id: string): InstantiatedEncounterEntity | null {
    const row = selectRow(
      this.db
        .select(ENCOUNTER_ENTITY_COLUMNS)
        .from(instantiatedEncounterEntities)
        .where(eq(instantiatedEncounterEntities.id, id)),
      encounterEntityRow
    );

    return row ? hydrateEncounterEntity(row) : null;
  }

  override listByEncounter(encounterId: string): InstantiatedEncounterEntity[] {
    return selectRows(
      this.db
        .select(ENCOUNTER_ENTITY_COLUMNS)
        .from(instantiatedEncounterEntities)
        .where(eq(instantiatedEncounterEntities.encounterId, encounterId))
        .orderBy(instantiatedEncounterEntities.createdAt, instantiatedEncounterEntities.id),
      encounterEntityRow
    ).map(hydrateEncounterEntity);
  }

  override markRemoved(id: string): InstantiatedEncounterEntity | null {
    runStatement(
      this.db
        .update(instantiatedEncounterEntities)
        .set({ status: 'removed', updatedAt: sql`CURRENT_TIMESTAMP` })
        .where(eq(instantiatedEncounterEntities.id, id))
    );

    return this.get(id);
  }
}
