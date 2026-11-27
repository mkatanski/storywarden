import type { GameDb } from '#infra/db/database.js';
import { prepareRowQuery, type RowQuery } from '#infra/db/row-query.js';
import type { CompendiumLookup } from './compendium-lookup.js';
import {
  compendiumRelationshipRowSchema,
  materializeRecord,
  materializeRelationship,
  type CompendiumRelationshipRow
} from './rows.js';
import type { GetRelatedInput, RelatedRecordResult } from './types.js';

/** Follows the relationship edges between compendium records of a pack. */
export class RelatedRecords {
  private readonly listOutbound: RowQuery<CompendiumRelationshipRow>;
  private readonly listReverse: RowQuery<CompendiumRelationshipRow>;

  constructor(
    db: GameDb,
    private readonly lookup: CompendiumLookup
  ) {
    this.listOutbound = prepareRowQuery(db, {
      label: 'compendium relationship',
      row: compendiumRelationshipRowSchema,
      sql: `SELECT relationship_kind AS relationshipKind,
                   source_kind AS sourceKind,
                   source_id AS sourceId,
                   target_kind AS targetKind,
                   target_id AS targetId,
                   qualifiers_json AS qualifiersJson
            FROM compendium_relationships
            WHERE pack_id = ? AND source_kind = ? AND source_id = ?
            ORDER BY relationship_kind, target_kind, target_id`
    });
    this.listReverse = prepareRowQuery(db, {
      label: 'compendium relationship',
      row: compendiumRelationshipRowSchema,
      sql: `SELECT relationship_kind AS relationshipKind,
                   source_kind AS sourceKind,
                   source_id AS sourceId,
                   target_kind AS targetKind,
                   target_id AS targetId,
                   qualifiers_json AS qualifiersJson
            FROM compendium_relationships
            WHERE pack_id = ? AND target_kind = ? AND target_id = ?
            ORDER BY relationship_kind, source_kind, source_id`
    });
  }

  /**
   * Follows the relationships of one record (outbound by default, or reverse) and returns each
   * edge with the record at its other end, filtered by relationship and target kinds.
   */
  get(input: GetRelatedInput): RelatedRecordResult[] {
    const limit = Math.max(0, input.limit ?? 20);
    const rows =
      input.direction === 'reverse'
        ? this.listReverse.all(input.packId, input.ref.kind, input.ref.id)
        : this.listOutbound.all(input.packId, input.ref.kind, input.ref.id);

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

      const relatedRow = this.lookup.getRowById(input.packId, relatedKind, relatedId);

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
}
