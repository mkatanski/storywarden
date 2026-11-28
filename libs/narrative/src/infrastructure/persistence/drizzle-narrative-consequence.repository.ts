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
  narrativeConsequenceRowSchema,
  type NarrativeConsequenceRow
} from '../../domain/narrative-consequence.types';
import type { NarrativePromotion } from '../../domain/relationship-state.types';
import {
  NarrativeConsequenceRepository,
  type CreateNarrativeConsequenceInput
} from '../../application/ports/narrative-consequence.repository';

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

  override create(input: CreateNarrativeConsequenceInput): void {
    runStatement(
      this.db.insert(narrativeConsequences).values({
        id: input.id,
        campaignId: input.campaignId,
        kind: input.kind,
        subjectRefKind: input.subjectRefKind ?? null,
        subjectRefId: input.subjectRefId ?? null,
        targetRefKind: input.targetRefKind ?? null,
        targetRefId: input.targetRefId ?? null,
        scope: input.scope,
        summary: input.summary,
        detailJson: input.detailJson,
        visibility: input.visibility,
        promotion: input.promotion,
        status: input.status
      })
    );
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

  override updatePromotion(id: string, promotion: NarrativePromotion): void {
    runStatement(
      this.db
        .update(narrativeConsequences)
        .set({ promotion, updatedAt: sql`CURRENT_TIMESTAMP` })
        .where(eq(narrativeConsequences.id, id))
    );
  }

  override updateStatus(
    id: string,
    status: 'active' | 'resolved' | 'superseded' | 'retired'
  ): void {
    runStatement(
      this.db
        .update(narrativeConsequences)
        .set({ status, updatedAt: sql`CURRENT_TIMESTAMP` })
        .where(eq(narrativeConsequences.id, id))
    );
  }
}
