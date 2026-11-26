import type { GameDb } from '../../db/database.js';
import { materializeRecord, type CompendiumRecordRow } from './rows.js';
import type { CompendiumLookupInput, CompendiumRecord, PreparedStatement } from './types.js';

type CompendiumLookupStatements = {
  getCompendiumById: PreparedStatement;
  getCompendiumByName: PreparedStatement;
  getCompendiumByAlias: PreparedStatement;
};

export function prepareCompendiumLookupStatements(db: GameDb) {
  const getCompendiumById = db.prepare(
    `SELECT kind,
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
  );
  const getCompendiumByName = db.prepare(
    `SELECT kind,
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
  );
  const getCompendiumByAlias = db.prepare(
    `SELECT records.kind,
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
  );

  return { getCompendiumById, getCompendiumByName, getCompendiumByAlias };
}

/** Finds one record of `kind` in the pack by id, then by name, then by alias. */
export function getCompendiumEntry(
  statements: CompendiumLookupStatements,
  input: CompendiumLookupInput
): CompendiumRecord | null {
  const byId = statements.getCompendiumById.get(input.packId, input.kind, input.idOrName) as
    CompendiumRecordRow | undefined;

  if (byId) {
    return materializeRecord(byId);
  }

  const byName = statements.getCompendiumByName.get(input.packId, input.kind, input.idOrName) as
    CompendiumRecordRow | undefined;

  if (byName) {
    return materializeRecord(byName);
  }

  const byAlias = statements.getCompendiumByAlias.get(input.packId, input.kind, input.idOrName) as
    CompendiumRecordRow | undefined;

  return byAlias ? materializeRecord(byAlias) : null;
}
