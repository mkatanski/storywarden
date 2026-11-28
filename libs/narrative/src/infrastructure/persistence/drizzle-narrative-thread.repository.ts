import { Injectable } from '@nestjs/common';
import { desc, eq, sql } from 'drizzle-orm';
import {
  DrizzleDatabase,
  narrativeThreads,
  runStatement,
  selectRow,
  selectRows,
  type DrizzleDb
} from '@storywarden/core/database';
import {
  narrativeThreadRowSchema,
  type NarrativeThreadRow
} from '../../domain/narrative-thread.types';
import type { NarrativePromotion } from '../../domain/relationship-state.types';
import {
  NarrativeThreadRepository,
  type CreateNarrativeThreadInput,
  type UpdateNarrativeThreadInput
} from '../../application/ports/narrative-thread.repository';

const narrativeThreadRow = { label: 'narrative thread', row: narrativeThreadRowSchema };

const NARRATIVE_THREAD_COLUMNS = {
  id: narrativeThreads.id,
  campaignId: narrativeThreads.campaignId,
  kind: narrativeThreads.kind,
  title: narrativeThreads.title,
  subjectRefKind: narrativeThreads.subjectRefKind,
  subjectRefId: narrativeThreads.subjectRefId,
  targetRefKind: narrativeThreads.targetRefKind,
  targetRefId: narrativeThreads.targetRefId,
  summary: narrativeThreads.summary,
  visibility: narrativeThreads.visibility,
  promotion: narrativeThreads.promotion,
  status: narrativeThreads.status,
  createdAt: narrativeThreads.createdAt,
  updatedAt: narrativeThreads.updatedAt
};

/**
 * The threads in the `narrative_threads` table, on the Drizzle client `DatabaseModule` provides.
 */
@Injectable()
export class DrizzleNarrativeThreadRepository extends NarrativeThreadRepository {
  private readonly db: DrizzleDb;

  constructor(database: DrizzleDatabase) {
    super();
    this.db = database.db;
  }

  override create(input: CreateNarrativeThreadInput): void {
    runStatement(
      this.db.insert(narrativeThreads).values({
        id: input.id,
        campaignId: input.campaignId,
        kind: input.kind,
        title: input.title,
        subjectRefKind: input.subjectRefKind ?? null,
        subjectRefId: input.subjectRefId ?? null,
        targetRefKind: input.targetRefKind ?? null,
        targetRefId: input.targetRefId ?? null,
        summary: input.summary,
        visibility: input.visibility,
        promotion: input.promotion,
        status: input.status
      })
    );
  }

  override get(id: string): NarrativeThreadRow | null {
    return (
      selectRow(
        this.db
          .select(NARRATIVE_THREAD_COLUMNS)
          .from(narrativeThreads)
          .where(eq(narrativeThreads.id, id)),
        narrativeThreadRow
      ) ?? null
    );
  }

  override listByCampaign(campaignId: string): NarrativeThreadRow[] {
    return selectRows(
      this.db
        .select(NARRATIVE_THREAD_COLUMNS)
        .from(narrativeThreads)
        .where(eq(narrativeThreads.campaignId, campaignId))
        .orderBy(desc(narrativeThreads.updatedAt), desc(narrativeThreads.id)),
      narrativeThreadRow
    );
  }

  override update(input: UpdateNarrativeThreadInput): void {
    runStatement(
      this.db
        .update(narrativeThreads)
        .set({
          title: input.title,
          summary: input.summary,
          status: input.status,
          updatedAt: sql`CURRENT_TIMESTAMP`
        })
        .where(eq(narrativeThreads.id, input.id))
    );
  }

  override updatePromotion(id: string, promotion: NarrativePromotion): void {
    runStatement(
      this.db
        .update(narrativeThreads)
        .set({ promotion, updatedAt: sql`CURRENT_TIMESTAMP` })
        .where(eq(narrativeThreads.id, id))
    );
  }

  override updateStatus(
    id: string,
    status: 'open' | 'advanced' | 'resolved' | 'closed' | 'superseded'
  ): void {
    runStatement(
      this.db
        .update(narrativeThreads)
        .set({ status, updatedAt: sql`CURRENT_TIMESTAMP` })
        .where(eq(narrativeThreads.id, id))
    );
  }
}
