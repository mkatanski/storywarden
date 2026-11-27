import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { SceneState } from '#shared/core-types.js';
import type { GameDb } from '#infra/db/database.js';
import { parseJsonColumn, prepareExistsQuery, prepareRowQuery } from '#infra/db/row-query.js';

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

type SessionRecord = z.infer<typeof sessionRecordSchema>;

const sceneStateRowSchema = z.object({ sceneStateJson: z.string() });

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

export type SessionRepository = {
  ensure(input: {
    id: string;
    campaignId: string;
    title: string;
    recap?: string;
    status?: SessionStatus;
  }): string;
  create(input: { campaignId: string; title: string }): string;
  get(id: string): SessionRecord | null;
  listByCampaign(campaignId: string): SessionRecord[];
  getLatestOpenByCampaign(campaignId: string): SessionRecord | null;
  close(id: string): void;
  updateRecap(id: string, recap: string): void;
  getSceneState(id: string): SceneState | null;
  setSceneState(id: string, sceneState: SceneState): void;
};

function prepareSessionQueries(db: GameDb) {
  return {
    openSession: prepareExistsQuery(
      db,
      `SELECT 1
           FROM sessions
           WHERE campaign_id = ?
             AND status = 'open'
           LIMIT 1`
    ),
    selectById: prepareRowQuery(db, {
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
    }),
    selectByCampaign: prepareRowQuery(db, {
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
    }),
    selectLatestOpenByCampaign: prepareRowQuery(db, {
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
    }),
    selectSceneState: prepareRowQuery(db, {
      label: 'session scene state',
      row: sceneStateRowSchema,
      sql: 'SELECT scene_state_json AS sceneStateJson FROM session_scene_state WHERE session_id = ?'
    })
  };
}

export function createSessionRepository(db: GameDb) {
  const queries = prepareSessionQueries(db);
  const repository: SessionRepository = {
    ensure(input: {
      id: string;
      campaignId: string;
      title: string;
      recap?: string;
      status?: SessionStatus;
    }) {
      db.prepare(
        `INSERT INTO sessions (id, campaign_id, title, recap, status)
         VALUES (@id, @campaignId, @title, @recap, @status)
         ON CONFLICT(id) DO NOTHING`
      ).run({
        ...input,
        recap: input.recap ?? '',
        status: input.status ?? 'open'
      });

      return input.id;
    },
    create(input: { campaignId: string; title: string }) {
      const id = randomUUID();

      if (queries.openSession.exists(input.campaignId)) {
        throw new Error(`Cannot create an open session for campaign ${input.campaignId}`);
      }

      db.prepare(
        `INSERT INTO sessions (id, campaign_id, title, status)
         VALUES (?, ?, ?, 'open')`
      ).run(id, input.campaignId, input.title);

      return id;
    },
    get(id: string): SessionRecord | null {
      return queries.selectById.get(id) ?? null;
    },
    listByCampaign(campaignId: string): SessionRecord[] {
      return queries.selectByCampaign.all(campaignId);
    },
    getLatestOpenByCampaign(campaignId: string): SessionRecord | null {
      return queries.selectLatestOpenByCampaign.get(campaignId) ?? null;
    },
    close(id: string) {
      db.prepare(
        `UPDATE sessions
         SET status = 'closed',
             closed_at = CURRENT_TIMESTAMP
         WHERE id = ?
           AND status = 'open'`
      ).run(id);
    },
    updateRecap(id: string, recap: string) {
      db.prepare('UPDATE sessions SET recap = ? WHERE id = ?').run(recap, id);
    },
    getSceneState(id: string): SceneState | null {
      const row = queries.selectSceneState.get(id);

      return row
        ? parseJsonColumn(storedSceneStateSchema, row.sceneStateJson, {
            column: 'scene_state_json',
            owner: `session ${id}`
          })
        : null;
    },
    setSceneState(id: string, sceneState: SceneState) {
      db.prepare(
        `
        INSERT INTO session_scene_state (session_id, scene_state_json)
        VALUES (?, ?)
        ON CONFLICT(session_id) DO UPDATE SET
          scene_state_json = excluded.scene_state_json
      `
      ).run(id, JSON.stringify(sceneState));
    }
  };

  return repository;
}
