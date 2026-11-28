import type { GameDb } from '#infra/db/database.js';
import { prepareRowQuery, type RowQuery } from '#infra/db/row-query.js';
import { compendiumRecordRowSchema, materializeRecord, type CompendiumRecordRow } from './rows.js';
import type { CompendiumLookupInput, CompendiumRecord } from './types.js';

/** Finds single compendium records of a pack. The related records and play bundles share it. */
export class CompendiumLookup {
  private readonly selectById: RowQuery<CompendiumRecordRow>;
  private readonly selectByName: RowQuery<CompendiumRecordRow>;
  private readonly selectByAlias: RowQuery<CompendiumRecordRow>;

  constructor(db: GameDb) {
    this.selectById = prepareRowQuery(db, {
      label: 'compendium record',
      row: compendiumRecordRowSchema,
      sql: `SELECT kind,
                   record_id AS id,
                   name,
                   aliases_json AS aliasesJson,
                   summary,
                   text,
                   tags_json AS tagsJson,
                   facets_json AS facetsJson,
                   linked_rules_json AS linkedRulesJson,
                   relationships_json AS relationshipsJson,
                   source_json AS sourceJson,
                   data_json AS dataJson
            FROM compendium_records
            WHERE pack_id = ? AND kind = ? AND record_id = ?`
    });
    this.selectByName = prepareRowQuery(db, {
      label: 'compendium record',
      row: compendiumRecordRowSchema,
      sql: `SELECT kind,
                   record_id AS id,
                   name,
                   aliases_json AS aliasesJson,
                   summary,
                   text,
                   tags_json AS tagsJson,
                   facets_json AS facetsJson,
                   linked_rules_json AS linkedRulesJson,
                   relationships_json AS relationshipsJson,
                   source_json AS sourceJson,
                   data_json AS dataJson
            FROM compendium_records
            WHERE pack_id = ? AND kind = ? AND name = ? COLLATE NOCASE
            LIMIT 1`
    });
    this.selectByAlias = prepareRowQuery(db, {
      label: 'compendium record',
      row: compendiumRecordRowSchema,
      sql: `SELECT records.kind,
                   records.record_id AS id,
                   records.name,
                   records.aliases_json AS aliasesJson,
                   records.summary,
                   records.text,
                   records.tags_json AS tagsJson,
                   records.facets_json AS facetsJson,
                   records.linked_rules_json AS linkedRulesJson,
                   records.relationships_json AS relationshipsJson,
                   records.source_json AS sourceJson,
                   records.data_json AS dataJson
            FROM compendium_records AS records
            JOIN json_each(records.aliases_json) AS aliases
              ON 1 = 1
            WHERE records.pack_id = ?
              AND records.kind = ?
              AND lower(CAST(aliases.value AS TEXT)) = lower(?)
            LIMIT 1`
    });
  }

  /** Finds one record of `kind` in the pack by id, then by name, then by alias. */
  getEntry(input: CompendiumLookupInput): CompendiumRecord | null {
    const row =
      this.selectById.get(input.packId, input.kind, input.idOrName) ??
      this.selectByName.get(input.packId, input.kind, input.idOrName) ??
      this.selectByAlias.get(input.packId, input.kind, input.idOrName);

    return row ? materializeRecord(row) : null;
  }

  /** The stored row of one record, by id only, or `undefined` when the pack has no such record. */
  getRowById(packId: string, kind: string, recordId: string): CompendiumRecordRow | undefined {
    return this.selectById.get(packId, kind, recordId);
  }
}
