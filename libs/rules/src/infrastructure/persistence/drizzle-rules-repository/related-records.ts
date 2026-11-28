import { and, eq } from 'drizzle-orm';
import { compendiumRelationships, selectRows, type DrizzleDb } from '@storywarden/core/database';
import type { CompendiumLookup } from './compendium-lookup';
import {
  COMPENDIUM_RELATIONSHIP_COLUMNS,
  compendiumRelationshipRow,
  materializeRecord,
  materializeRelationship,
  type CompendiumRelationshipRow
} from './rows';
import type { GetRelatedInput, RelatedRecordResult } from '../../../domain/rules-lookup.types';

/** Follows the relationship edges between compendium records of a pack. */
export class RelatedRecords {
  constructor(
    private readonly db: DrizzleDb,
    private readonly lookup: CompendiumLookup
  ) {}

  /**
   * Follows the relationships of one record (outbound by default, or reverse) and returns each
   * edge with the record at its other end, filtered by relationship and target kinds.
   */
  get(input: GetRelatedInput): RelatedRecordResult[] {
    const limit = Math.max(0, input.limit ?? 20);
    const rows = input.direction === 'reverse' ? this.listReverse(input) : this.listOutbound(input);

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

  /** The edges that start at `input.ref`, ordered by relationship kind, then target. */
  private listOutbound(input: GetRelatedInput): CompendiumRelationshipRow[] {
    return selectRows(
      this.db
        .select(COMPENDIUM_RELATIONSHIP_COLUMNS)
        .from(compendiumRelationships)
        .where(
          and(
            eq(compendiumRelationships.packId, input.packId),
            eq(compendiumRelationships.sourceKind, input.ref.kind),
            eq(compendiumRelationships.sourceId, input.ref.id)
          )
        )
        .orderBy(
          compendiumRelationships.relationshipKind,
          compendiumRelationships.targetKind,
          compendiumRelationships.targetId
        ),
      compendiumRelationshipRow
    );
  }

  /** The edges that end at `input.ref`, ordered by relationship kind, then source. */
  private listReverse(input: GetRelatedInput): CompendiumRelationshipRow[] {
    return selectRows(
      this.db
        .select(COMPENDIUM_RELATIONSHIP_COLUMNS)
        .from(compendiumRelationships)
        .where(
          and(
            eq(compendiumRelationships.packId, input.packId),
            eq(compendiumRelationships.targetKind, input.ref.kind),
            eq(compendiumRelationships.targetId, input.ref.id)
          )
        )
        .orderBy(
          compendiumRelationships.relationshipKind,
          compendiumRelationships.sourceKind,
          compendiumRelationships.sourceId
        ),
      compendiumRelationshipRow
    );
  }
}
