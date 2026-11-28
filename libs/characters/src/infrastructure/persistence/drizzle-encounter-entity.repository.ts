import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { Injectable } from '@nestjs/common';
import type { InstantiatedEncounterEntity } from '../../domain/encounter-entity.types';
import {
  GameDatabase,
  type GameDb,
  parseJsonColumn,
  prepareRowQuery,
  type RowQuery
} from '@storywarden/core/database';
import {
  EncounterEntityRepository,
  type CreateEncounterEntityInput
} from '../../application/ports/encounter-entity.repository';

const encounterEntityRowSchema = z.object({
  id: z.string(),
  encounterId: z.string(),
  blueprintRefKind: z.string(),
  blueprintRefId: z.string(),
  displayName: z.string(),
  summaryJson: z.string(),
  sideKey: z.string().nullable(),
  moduleStateJson: z.string(),
  status: z.enum(['active', 'removed']) satisfies z.ZodType<InstantiatedEncounterEntity['status']>,
  createdAt: z.string(),
  updatedAt: z.string()
});

type EncounterEntitySqlRow = z.infer<typeof encounterEntityRowSchema>;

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

/** The encounter entities in `instantiated_encounter_entities`, on the connection `DatabaseModule` provides. */
@Injectable()
export class SqliteEncounterEntityRepository extends EncounterEntityRepository {
  private readonly db: GameDb;
  private readonly selectById: RowQuery<EncounterEntitySqlRow>;
  private readonly selectByEncounter: RowQuery<EncounterEntitySqlRow>;

  constructor(database: GameDatabase) {
    super();
    this.db = database.connection;
    this.selectById = prepareRowQuery(this.db, {
      label: 'encounter entity',
      row: encounterEntityRowSchema,
      sql: `SELECT
             id,
             encounter_id AS encounterId,
             blueprint_ref_kind AS blueprintRefKind,
             blueprint_ref_id AS blueprintRefId,
             display_name AS displayName,
             summary_json AS summaryJson,
             side_key AS sideKey,
             module_state_json AS moduleStateJson,
             status,
             created_at AS createdAt,
             updated_at AS updatedAt
           FROM instantiated_encounter_entities
           WHERE id = ?`
    });
    this.selectByEncounter = prepareRowQuery(this.db, {
      label: 'encounter entity',
      row: encounterEntityRowSchema,
      sql: `SELECT
             id,
             encounter_id AS encounterId,
             blueprint_ref_kind AS blueprintRefKind,
             blueprint_ref_id AS blueprintRefId,
             display_name AS displayName,
             summary_json AS summaryJson,
             side_key AS sideKey,
             module_state_json AS moduleStateJson,
             status,
             created_at AS createdAt,
             updated_at AS updatedAt
           FROM instantiated_encounter_entities
           WHERE encounter_id = ?
           ORDER BY created_at, id`
    });
  }

  override create(input: CreateEncounterEntityInput): InstantiatedEncounterEntity {
    const id = input.id ?? randomUUID();
    this.db
      .prepare(
        `INSERT INTO instantiated_encounter_entities (
           id,
           encounter_id,
           blueprint_ref_kind,
           blueprint_ref_id,
           display_name,
           summary_json,
           side_key,
           module_state_json,
           status
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.encounterId,
        input.blueprintRef.kind,
        input.blueprintRef.id,
        input.displayName,
        JSON.stringify(input.summary),
        input.sideKey ?? null,
        JSON.stringify(input.moduleState ?? {}),
        input.status
      );

    const entity = this.get(id);

    if (!entity) {
      throw new Error(`Encounter entity not found after create: ${id}`);
    }

    return entity;
  }

  override get(id: string): InstantiatedEncounterEntity | null {
    const row = this.selectById.get(id);

    return row ? hydrateEncounterEntity(row) : null;
  }

  override listByEncounter(encounterId: string): InstantiatedEncounterEntity[] {
    return this.selectByEncounter.all(encounterId).map(hydrateEncounterEntity);
  }

  override markRemoved(id: string): InstantiatedEncounterEntity | null {
    this.db
      .prepare(
        `UPDATE instantiated_encounter_entities
         SET status = 'removed',
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`
      )
      .run(id);

    return this.get(id);
  }
}
