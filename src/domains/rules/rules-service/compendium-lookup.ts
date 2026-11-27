import type { GameDb } from '#infra/db/database.js';
import { prepareRowQuery } from '#infra/db/row-query.js';
import { compendiumRecordRowSchema, materializeRecord } from './rows.js';
import type { CompendiumLookupInput, CompendiumRecord } from './types.js';

type CompendiumLookupStatements = ReturnType<typeof prepareCompendiumLookupStatements>;

export function prepareCompendiumLookupStatements(db: GameDb) {
  const getCompendiumById = prepareRowQuery(db, {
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
  const getCompendiumByName = prepareRowQuery(db, {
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
  const getCompendiumByAlias = prepareRowQuery(db, {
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

  return { getCompendiumById, getCompendiumByName, getCompendiumByAlias };
}

/** Finds one record of `kind` in the pack by id, then by name, then by alias. */
export function getCompendiumEntry(
  statements: CompendiumLookupStatements,
  input: CompendiumLookupInput
): CompendiumRecord | null {
  const row =
    statements.getCompendiumById.get(input.packId, input.kind, input.idOrName) ??
    statements.getCompendiumByName.get(input.packId, input.kind, input.idOrName) ??
    statements.getCompendiumByAlias.get(input.packId, input.kind, input.idOrName);

  return row ? materializeRecord(row) : null;
}
