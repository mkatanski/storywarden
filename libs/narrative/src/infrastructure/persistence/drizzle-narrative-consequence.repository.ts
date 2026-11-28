import { Injectable } from '@nestjs/common';
import { desc, eq, sql } from 'drizzle-orm';
import {
  DrizzleDatabase,
  narrativeConsequences,
  runStatement,
  selectRow,
  selectRows,
  type DrizzleDb
} from '@storywarden/core/database';
import {
  NarrativeConsequence,
  type NarrativeConsequenceData
} from '../../domain/narrative-consequence';
import {
  narrativeConsequenceRowSchema,
  type NarrativeConsequenceRow
} from '../../domain/narrative-consequence.types';
import { NarrativeConsequenceRepository } from '../../application/ports/narrative-consequence.repository';

const narrativeConsequenceRow = {
  label: 'narrative consequence',
  row: narrativeConsequenceRowSchema
};

const NARRATIVE_CONSEQUENCE_COLUMNS = {
  id: narrativeConsequences.id,
  campaignId: narrativeConsequences.campaignId,
  kind: narrativeConsequences.kind,
  subjectRefKind: narrativeConsequences.subjectRefKind,
  subjectRefId: narrativeConsequences.subjectRefId,
  targetRefKind: narrativeConsequences.targetRefKind,
  targetRefId: narrativeConsequences.targetRefId,
  scope: narrativeConsequences.scope,
  summary: narrativeConsequences.summary,
  detailJson: narrativeConsequences.detailJson,
  visibility: narrativeConsequences.visibility,
  promotion: narrativeConsequences.promotion,
  status: narrativeConsequences.status,
  createdAt: narrativeConsequences.createdAt,
  updatedAt: narrativeConsequences.updatedAt
};

/** A stored consequence without its timestamps, as the aggregate holds it. */
function consequenceDataOf(row: NarrativeConsequenceRow): NarrativeConsequenceData {
  return {
    id: row.id,
    campaignId: row.campaignId,
    kind: row.kind,
    subjectRefKind: row.subjectRefKind,
    subjectRefId: row.subjectRefId,
    targetRefKind: row.targetRefKind,
    targetRefId: row.targetRefId,
    scope: row.scope,
    summary: row.summary,
    detailJson: row.detailJson,
    visibility: row.visibility,
    promotion: row.promotion,
    status: row.status
  };
}

/**
 * The consequences in the `narrative_consequences` table, on the Drizzle client `DatabaseModule`
 * provides.
 */
@Injectable()
export class DrizzleNarrativeConsequenceRepository extends NarrativeConsequenceRepository {
  private readonly db: DrizzleDb;

  constructor(database: DrizzleDatabase) {
    super();
    this.db = database.db;
  }

  override get(id: string): NarrativeConsequenceRow | null {
    return (
      selectRow(
        this.db
          .select(NARRATIVE_CONSEQUENCE_COLUMNS)
          .from(narrativeConsequences)
          .where(eq(narrativeConsequences.id, id)),
        narrativeConsequenceRow
      ) ?? null
    );
  }

  override listByCampaign(campaignId: string): NarrativeConsequenceRow[] {
    return selectRows(
      this.db
        .select(NARRATIVE_CONSEQUENCE_COLUMNS)
        .from(narrativeConsequences)
        .where(eq(narrativeConsequences.campaignId, campaignId))
        .orderBy(desc(narrativeConsequences.updatedAt), desc(narrativeConsequences.id)),
      narrativeConsequenceRow
    );
  }

  override load(id: string): NarrativeConsequence | null {
    const row = this.get(id);

    return row && NarrativeConsequence.restore(consequenceDataOf(row));
  }

  override add(consequence: NarrativeConsequence): void {
    const data = consequence.toData();

    runStatement(
      this.db.insert(narrativeConsequences).values({
        id: data.id,
        campaignId: data.campaignId,
        kind: data.kind,
        subjectRefKind: data.subjectRefKind,
        subjectRefId: data.subjectRefId,
        targetRefKind: data.targetRefKind,
        targetRefId: data.targetRefId,
        scope: data.scope,
        summary: data.summary,
        detailJson: data.detailJson,
        visibility: data.visibility,
        promotion: data.promotion,
        status: data.status
      })
    );
  }

  override save(consequence: NarrativeConsequence): void {
    const data = consequence.toData();

    runStatement(
      this.db
        .update(narrativeConsequences)
        .set({ promotion: data.promotion, status: data.status, updatedAt: sql`CURRENT_TIMESTAMP` })
        .where(eq(narrativeConsequences.id, data.id))
    );
  }
}
