import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { SceneState } from './types.js';
import type { GameDb } from '#infra/db/database.js';
import {
  parseJsonColumn,
  prepareExistsQuery,
  prepareRowQuery,
  type ExistsQuery,
  type RowQuery
} from '#infra/db/row-query.js';

const sessionStatusSchema = z.enum(['open', 'closed']);

type SessionStatus = z.infer<typeof sessionStatusSchema>;

const sessionRecordSchema = z.object({
  id: z.string(),
  campaignId: z.string(),
  title: z.string(),
  recap: z.string(),
  status: sessionStatusSchema,
  closedAt: z.string().nullable()
});

/** A `sessions` row, as `get` and the lists return it. */
export type SessionRecord = z.infer<typeof sessionRecordSchema>;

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

/** What `SessionRepository.ensure` writes; a new session starts open with an empty recap. */
export type EnsureSessionInput = {
  id: string;
  campaignId: string;
  title: string;
  recap?: string;
  status?: SessionStatus;
};

/** The play sessions of every campaign, with each session's recap and scene state. */
export interface SessionRepository {
  /** Adds the session unless its id already exists, and returns the id. */
  ensure(input: EnsureSessionInput): string;
  /** Adds an open session under a new id; refuses while the campaign has an open session. */
  create(input: { campaignId: string; title: string }): string;
  get(id: string): SessionRecord | null;
  /** Open sessions first, then newest first. */
  listByCampaign(campaignId: string): SessionRecord[];
  getLatestOpenByCampaign(campaignId: string): SessionRecord | null;
  /** Closes the session if it is open. */
  close(id: string): void;
  updateRecap(id: string, recap: string): void;
  getSceneState(id: string): SceneState | null;
  setSceneState(id: string, sceneState: SceneState): void;
}

export class SqliteSessionRepository implements SessionRepository {
  private readonly openSession: ExistsQuery;
  private readonly selectById: RowQuery<SessionRecord>;
  private readonly selectByCampaign: RowQuery<SessionRecord>;
  private readonly selectLatestOpenByCampaign: RowQuery<SessionRecord>;
  private readonly selectSceneState: RowQuery<SceneStateRow>;

  constructor(private readonly db: GameDb) {
    this.openSession = prepareExistsQuery(
      db,
      `SELECT 1
           FROM sessions
           WHERE campaign_id = ?
             AND status = 'open'
           LIMIT 1`
    );
    this.selectById = prepareRowQuery(db, {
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
    this.selectByCampaign = prepareRowQuery(db, {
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
    this.selectLatestOpenByCampaign = prepareRowQuery(db, {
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
    this.selectSceneState = prepareRowQuery(db, {
      label: 'session scene state',
      row: sceneStateRowSchema,
      sql: 'SELECT scene_state_json AS sceneStateJson FROM session_scene_state WHERE session_id = ?'
    });
  }

  ensure(input: EnsureSessionInput): string {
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

  create(input: { campaignId: string; title: string }): string {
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

  get(id: string): SessionRecord | null {
    return this.selectById.get(id) ?? null;
  }

  listByCampaign(campaignId: string): SessionRecord[] {
    return this.selectByCampaign.all(campaignId);
  }

  getLatestOpenByCampaign(campaignId: string): SessionRecord | null {
    return this.selectLatestOpenByCampaign.get(campaignId) ?? null;
  }

  close(id: string): void {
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

  updateRecap(id: string, recap: string): void {
    this.db.prepare('UPDATE sessions SET recap = ? WHERE id = ?').run(recap, id);
  }

  getSceneState(id: string): SceneState | null {
    const row = this.selectSceneState.get(id);

    return row
      ? parseJsonColumn(storedSceneStateSchema, row.sceneStateJson, {
          column: 'scene_state_json',
          owner: `session ${id}`
        })
      : null;
  }

  setSceneState(id: string, sceneState: SceneState): void {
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

/** Migration wrapper for SW-65: tests still call it. Removed with the other `createX` wrappers. */
export function createSessionRepository(db: GameDb): SessionRepository {
  return new SqliteSessionRepository(db);
}
