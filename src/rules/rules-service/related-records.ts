import type { GameDb } from '../../db/database.js';
import {
  materializeRecord,
  materializeRelationship,
  type CompendiumRecordRow,
  type CompendiumRelationshipRow
} from './rows.js';
import type { GetRelatedInput, PreparedStatement, RelatedRecordResult } from './types.js';

export type RelatedRecordsDeps = {
  listOutboundRelationships: PreparedStatement;
  listReverseRelationships: PreparedStatement;
  getCompendiumById: PreparedStatement;
};

export function prepareRelationshipStatements(db: GameDb) {
  const listOutboundRelationships = db.prepare(
    `SELECT relationship_kind AS relationshipKind,
            source_kind AS sourceKind,
            source_id AS sourceId,
            target_kind AS targetKind,
            target_id AS targetId,
            qualifiers_json AS qualifiersJson
     FROM compendium_relationships
     WHERE pack_id = ? AND source_kind = ? AND source_id = ?
     ORDER BY relationship_kind, target_kind, target_id`
  );
  const listReverseRelationships = db.prepare(
    `SELECT relationship_kind AS relationshipKind,
            source_kind AS sourceKind,
            source_id AS sourceId,
            target_kind AS targetKind,
            target_id AS targetId,
            qualifiers_json AS qualifiersJson
     FROM compendium_relationships
     WHERE pack_id = ? AND target_kind = ? AND target_id = ?
     ORDER BY relationship_kind, source_kind, source_id`
  );

  return { listOutboundRelationships, listReverseRelationships };
}

/**
 * Follows the relationships of one record (outbound by default, or reverse) and returns each
 * edge with the record at its other end, filtered by relationship and target kinds.
 */
export function getRelatedRecords(
  deps: RelatedRecordsDeps,
  input: GetRelatedInput
): RelatedRecordResult[] {
  const limit = Math.max(0, input.limit ?? 20);
  const rows = (
    input.direction === 'reverse'
      ? deps.listReverseRelationships.all(input.packId, input.ref.kind, input.ref.id)
      : deps.listOutboundRelationships.all(input.packId, input.ref.kind, input.ref.id)
  ) as CompendiumRelationshipRow[];

  const results: RelatedRecordResult[] = [];

  for (const row of rows) {
    if (results.length >= limit) {
      break;
    }

    const relatedKind = input.direction === 'reverse' ? row.sourceKind : row.targetKind;
    const relatedId = input.direction === 'reverse' ? row.sourceId : row.targetId;

    if (input.relationshipKinds && !input.relationshipKinds.includes(row.relationshipKind)) {
      continue;
    }

    if (input.targetKinds && !input.targetKinds.includes(relatedKind)) {
      continue;
    }

    const relatedRow = deps.getCompendiumById.get(input.packId, relatedKind, relatedId) as
      CompendiumRecordRow | undefined;

    if (!relatedRow) {
      continue;
    }

    results.push({
      relationship: materializeRelationship(row),
      record: materializeRecord(relatedRow)
    });
  }

  return results;
}
