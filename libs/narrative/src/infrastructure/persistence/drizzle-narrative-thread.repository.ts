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
import { NarrativeThread, type NarrativeThreadData } from '../../domain/narrative-thread';
import {
  narrativeThreadRowSchema,
  type NarrativeThreadRow
} from '../../domain/narrative-thread.types';
import { NarrativeThreadRepository } from '../../application/ports/narrative-thread.repository';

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

/** A stored thread without its timestamps, as the aggregate holds it. */
function threadDataOf(row: NarrativeThreadRow): NarrativeThreadData {
  return {
    id: row.id,
    campaignId: row.campaignId,
    kind: row.kind,
    title: row.title,
    subjectRefKind: row.subjectRefKind,
    subjectRefId: row.subjectRefId,
    targetRefKind: row.targetRefKind,
    targetRefId: row.targetRefId,
    summary: row.summary,
    visibility: row.visibility,
    promotion: row.promotion,
    status: row.status
  };
}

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

  override load(id: string): NarrativeThread | null {
    const row = this.get(id);

    return row && NarrativeThread.restore(threadDataOf(row));
  }

  override add(thread: NarrativeThread): void {
    const data = thread.toData();

    runStatement(
      this.db.insert(narrativeThreads).values({
        id: data.id,
        campaignId: data.campaignId,
        kind: data.kind,
        title: data.title,
        subjectRefKind: data.subjectRefKind,
        subjectRefId: data.subjectRefId,
        targetRefKind: data.targetRefKind,
        targetRefId: data.targetRefId,
        summary: data.summary,
        visibility: data.visibility,
        promotion: data.promotion,
        status: data.status
      })
    );
  }

  override save(thread: NarrativeThread): void {
    const data = thread.toData();

    runStatement(
      this.db
        .update(narrativeThreads)
        .set({
          title: data.title,
          summary: data.summary,
          promotion: data.promotion,
          status: data.status,
          updatedAt: sql`CURRENT_TIMESTAMP`
        })
        .where(eq(narrativeThreads.id, data.id))
    );
  }
}
