import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { and, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  DrizzleDatabase,
  parseJsonColumn,
  runStatement,
  selectExists,
  selectRow,
  selectRows,
  sessionSceneState,
  sessions,
  type DrizzleDb
} from '@storywarden/core/database';
import type { SceneState } from '../../domain/scene.types';
import { Session } from '../../domain/session';
import { sessionRecordSchema, type SessionRecord } from '../../domain/session.types';
import {
  SessionRepository,
  type EnsureSessionInput
} from '../../application/ports/session.repository';

const sessionRow = { label: 'session', row: sessionRecordSchema };
const sceneStateRow = {
  label: 'session scene state',
  row: z.object({ sceneStateJson: z.string() })
};

const SESSION_COLUMNS = {
  id: sessions.id,
  campaignId: sessions.campaignId,
  title: sessions.title,
  recap: sessions.recap,
  status: sessions.status,
  closedAt: sessions.closedAt
};

// The scene state as `setSceneState` writes it. A session's `Scene` holds the stricter rules
// (non-empty location and title, a round of at least zero) of an update before it is saved.
const storedSceneStateSchema = z.object({
  locationId: z.string(),
  title: z.string(),
  summary: z.string(),
  activeNpcIds: z.array(z.string()),
  openThreads: z.array(z.string()),
  round: z.number().int()
}) satisfies z.ZodType<SceneState>;

/**
 * The sessions in the `sessions` table and their scene states in `session_scene_state`, on the
 * Drizzle client `DatabaseModule` provides.
 */
@Injectable()
export class DrizzleSessionRepository extends SessionRepository {
  private readonly db: DrizzleDb;

  constructor(database: DrizzleDatabase) {
    super();
    this.db = database.db;
  }

  override ensure(input: EnsureSessionInput): string {
    runStatement(
      this.db
        .insert(sessions)
        .values({
          id: input.id,
          campaignId: input.campaignId,
          title: input.title,
          recap: input.recap ?? '',
          status: input.status ?? 'open'
        })
        .onConflictDoNothing({ target: sessions.id })
    );

    return input.id;
  }

  override create(input: { id?: string; campaignId: string; title: string }): string {
    const id = input.id ?? randomUUID();
    const openSessionExists = selectExists(
      this.db
        .select({ found: sql`1` })
        .from(sessions)
        .where(and(eq(sessions.campaignId, input.campaignId), eq(sessions.status, 'open')))
        .limit(1)
    );

    if (openSessionExists) {
      throw new Error(`Cannot create an open session for campaign ${input.campaignId}`);
    }

    runStatement(
      this.db
        .insert(sessions)
        .values({ id, campaignId: input.campaignId, title: input.title, status: 'open' })
    );

    return id;
  }

  override get(id: string): SessionRecord | null {
    return (
      selectRow(
        this.db.select(SESSION_COLUMNS).from(sessions).where(eq(sessions.id, id)),
        sessionRow
      ) ?? null
    );
  }

  override load(id: string): Session | null {
    const record = this.get(id);

    return record && Session.restore(record, this.getSceneState(id));
  }

  override listByCampaign(campaignId: string): SessionRecord[] {
    return selectRows(
      this.db
        .select(SESSION_COLUMNS)
        .from(sessions)
        .where(eq(sessions.campaignId, campaignId))
        .orderBy(
          desc(sql`(${sessions.status} = 'open')`),
          desc(sessions.createdAt),
          desc(sessions.id)
        ),
      sessionRow
    );
  }

  override getLatestOpenByCampaign(campaignId: string): SessionRecord | null {
    return (
      selectRow(
        this.db
          .select(SESSION_COLUMNS)
          .from(sessions)
          .where(and(eq(sessions.campaignId, campaignId), eq(sessions.status, 'open')))
          .orderBy(desc(sessions.createdAt), desc(sessions.id))
          .limit(1),
        sessionRow
      ) ?? null
    );
  }

  override close(id: string): void {
    runStatement(
      this.db
        .update(sessions)
        .set({ status: 'closed', closedAt: sql`CURRENT_TIMESTAMP` })
        .where(and(eq(sessions.id, id), eq(sessions.status, 'open')))
    );
  }

  override updateRecap(id: string, recap: string): void {
    runStatement(this.db.update(sessions).set({ recap }).where(eq(sessions.id, id)));
  }

  override getSceneState(id: string): SceneState | null {
    const row = selectRow(
      this.db
        .select({ sceneStateJson: sessionSceneState.sceneStateJson })
        .from(sessionSceneState)
        .where(eq(sessionSceneState.sessionId, id)),
      sceneStateRow
    );

    return row
      ? parseJsonColumn(storedSceneStateSchema, row.sceneStateJson, {
          column: 'scene_state_json',
          owner: `session ${id}`
        })
      : null;
  }

  override setSceneState(id: string, sceneState: SceneState): void {
    runStatement(
      this.db
        .insert(sessionSceneState)
        .values({ sessionId: id, sceneStateJson: JSON.stringify(sceneState) })
        .onConflictDoUpdate({
          target: sessionSceneState.sessionId,
          set: { sceneStateJson: sql`excluded.scene_state_json` }
        })
    );
  }
}
