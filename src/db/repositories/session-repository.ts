import { randomUUID } from 'node:crypto';
import type { SceneState } from '../../core/types.js';
import type { GameDb } from '../database.js';

type SessionRecord = {
  id: string;
  campaignId: string;
  title: string;
  recap: string;
};

export type SessionRepository = {
  ensure(input: {
    id: string;
    campaignId: string;
    title: string;
    recap?: string;
  }): string;
  create(input: { campaignId: string; title: string }): string;
  get(id: string): SessionRecord | null;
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
    }) {
      db.prepare(
        `INSERT INTO sessions (id, campaign_id, title, recap)
         VALUES (@id, @campaignId, @title, @recap)
         ON CONFLICT(id) DO NOTHING`
      ).run({
        ...input,
        recap: input.recap ?? ''
      });

      return input.id;
    },
    create(input: { campaignId: string; title: string }) {
      const id = randomUUID();

      db.prepare(
        'INSERT INTO sessions (id, campaign_id, title) VALUES (?, ?, ?)'
      ).run(id, input.campaignId, input.title);

      return id;
    },
    get(
      id: string
    ): { id: string; campaignId: string; title: string; recap: string } | null {
      return (
        db
        .prepare(
          'SELECT id, campaign_id AS campaignId, title, recap FROM sessions WHERE id = ?'
        )
        .get(id) as { id: string; campaignId: string; title: string; recap: string } | null
      ) ?? null;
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
      db.prepare(`
        INSERT INTO session_scene_state (session_id, scene_state_json)
        VALUES (?, ?)
        ON CONFLICT(session_id) DO UPDATE SET
          scene_state_json = excluded.scene_state_json
      `).run(id, JSON.stringify(sceneState));
    }
  };

  return repository;
}
