import { randomUUID } from 'node:crypto';
import type { SceneState } from '../../core/types.js';
import type { GameDb } from '../database.js';

type SessionStatus = 'open' | 'closed';

type SessionRecord = {
  id: string;
  campaignId: string;
  title: string;
  recap: string;
  status: SessionStatus;
  closedAt: string | null;
};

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

export function createSessionRepository(db: GameDb) {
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

      const openSession = db
        .prepare(
          `SELECT 1
           FROM sessions
           WHERE campaign_id = ?
             AND status = 'open'
           LIMIT 1`
        )
        .get(input.campaignId) as { 1: number } | undefined;

      if (openSession) {
        throw new Error(`Cannot create an open session for campaign ${input.campaignId}`);
      }

      db.prepare(
        `INSERT INTO sessions (id, campaign_id, title, status)
         VALUES (?, ?, ?, 'open')`
      ).run(id, input.campaignId, input.title);

      return id;
    },
    get(id: string): SessionRecord | null {
      return (
        (db
          .prepare(
            `SELECT
               id,
               campaign_id AS campaignId,
               title,
               recap,
               status,
               closed_at AS closedAt
             FROM sessions
             WHERE id = ?`
          )
          .get(id) as SessionRecord | null) ?? null
      );
    },
    listByCampaign(campaignId: string): SessionRecord[] {
      return db
        .prepare(
          `SELECT
             id,
             campaign_id AS campaignId,
             title,
             recap,
             status,
             closed_at AS closedAt
           FROM sessions
           WHERE campaign_id = ?
           ORDER BY (status = 'open') DESC, created_at DESC, id DESC`
        )
        .all(campaignId) as SessionRecord[];
    },
    getLatestOpenByCampaign(campaignId: string): SessionRecord | null {
      return (
        (db
          .prepare(
            `SELECT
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
          )
          .get(campaignId) as SessionRecord | null) ?? null
      );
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
      const row = db
        .prepare(
          'SELECT scene_state_json AS sceneStateJson FROM session_scene_state WHERE session_id = ?'
        )
        .get(id) as { sceneStateJson: string } | undefined;

      return row ? (JSON.parse(row.sceneStateJson) as SceneState) : null;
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
