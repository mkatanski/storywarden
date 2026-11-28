import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import {
  GameDatabase,
  parseJsonColumn,
  prepareExistsQuery,
  prepareRowQuery,
  type ExistsQuery,
  type GameDb,
  type RowQuery
} from '@storywarden/core/database';
import type { SceneState } from '../../domain/scene.types';
import { sessionRecordSchema, type SessionRecord } from '../../domain/session.types';
import {
  SessionRepository,
  type EnsureSessionInput
} from '../../application/ports/session.repository';

const sceneStateRowSchema = z.object({ sceneStateJson: z.string() });

type SceneStateRow = z.infer<typeof sceneStateRowSchema>;

// The scene state as `setSceneState` writes it. The scene tools check the stricter input rules
// (non-empty location and title, a round of at least zero) before they save one.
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
 * connection `DatabaseModule` provides.
 */
@Injectable()
export class SqliteSessionRepository extends SessionRepository {
  private readonly db: GameDb;
  private readonly openSession: ExistsQuery;
  private readonly selectById: RowQuery<SessionRecord>;
  private readonly selectByCampaign: RowQuery<SessionRecord>;
  private readonly selectLatestOpenByCampaign: RowQuery<SessionRecord>;
  private readonly selectSceneState: RowQuery<SceneStateRow>;

  constructor(database: GameDatabase) {
    super();
    this.db = database.connection;
    this.openSession = prepareExistsQuery(
      this.db,
      `SELECT 1
           FROM sessions
           WHERE campaign_id = ?
             AND status = 'open'
           LIMIT 1`
    );
    this.selectById = prepareRowQuery(this.db, {
      label: 'session',
      row: sessionRecordSchema,
      sql: `SELECT
               id,
               campaign_id AS campaignId,
               title,
               recap,
               status,
               closed_at AS closedAt
             FROM sessions
             WHERE id = ?`
    });
    this.selectByCampaign = prepareRowQuery(this.db, {
      label: 'session',
      row: sessionRecordSchema,
      sql: `SELECT
             id,
             campaign_id AS campaignId,
             title,
             recap,
             status,
             closed_at AS closedAt
           FROM sessions
           WHERE campaign_id = ?
           ORDER BY (status = 'open') DESC, created_at DESC, id DESC`
    });
    this.selectLatestOpenByCampaign = prepareRowQuery(this.db, {
      label: 'session',
      row: sessionRecordSchema,
      sql: `SELECT
               id,
               campaign_id AS campaignId,
               title,
               recap,
               status,
               closed_at AS closedAt
             FROM sessions
             WHERE campaign_id = ?
               AND status = 'open'
             ORDER BY created_at DESC, id DESC
             LIMIT 1`
    });
    this.selectSceneState = prepareRowQuery(this.db, {
      label: 'session scene state',
      row: sceneStateRowSchema,
      sql: 'SELECT scene_state_json AS sceneStateJson FROM session_scene_state WHERE session_id = ?'
    });
  }

  override ensure(input: EnsureSessionInput): string {
    this.db
      .prepare(
        `INSERT INTO sessions (id, campaign_id, title, recap, status)
         VALUES (@id, @campaignId, @title, @recap, @status)
         ON CONFLICT(id) DO NOTHING`
      )
      .run({
        ...input,
        recap: input.recap ?? '',
        status: input.status ?? 'open'
      });

    return input.id;
  }

  override create(input: { campaignId: string; title: string }): string {
    const id = randomUUID();

    if (this.openSession.exists(input.campaignId)) {
      throw new Error(`Cannot create an open session for campaign ${input.campaignId}`);
    }

    this.db
      .prepare(
        `INSERT INTO sessions (id, campaign_id, title, status)
         VALUES (?, ?, ?, 'open')`
      )
      .run(id, input.campaignId, input.title);

    return id;
  }

  override get(id: string): SessionRecord | null {
    return this.selectById.get(id) ?? null;
  }

  override listByCampaign(campaignId: string): SessionRecord[] {
    return this.selectByCampaign.all(campaignId);
  }

  override getLatestOpenByCampaign(campaignId: string): SessionRecord | null {
    return this.selectLatestOpenByCampaign.get(campaignId) ?? null;
  }

  override close(id: string): void {
    this.db
      .prepare(
        `UPDATE sessions
         SET status = 'closed',
             closed_at = CURRENT_TIMESTAMP
         WHERE id = ?
           AND status = 'open'`
      )
      .run(id);
  }

  override updateRecap(id: string, recap: string): void {
    this.db.prepare('UPDATE sessions SET recap = ? WHERE id = ?').run(recap, id);
  }

  override getSceneState(id: string): SceneState | null {
    const row = this.selectSceneState.get(id);

    return row
      ? parseJsonColumn(storedSceneStateSchema, row.sceneStateJson, {
          column: 'scene_state_json',
          owner: `session ${id}`
        })
      : null;
  }

  override setSceneState(id: string, sceneState: SceneState): void {
    this.db
      .prepare(
        `
        INSERT INTO session_scene_state (session_id, scene_state_json)
        VALUES (?, ?)
        ON CONFLICT(session_id) DO UPDATE SET
          scene_state_json = excluded.scene_state_json
      `
      )
      .run(id, JSON.stringify(sceneState));
  }
}
