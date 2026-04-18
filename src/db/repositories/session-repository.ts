import { randomUUID } from 'node:crypto';
import type { CharacterSummary, SceneState } from '../../core/types.js';
import type { GameDb } from '../database.js';

export function createSessionRepository(db: GameDb) {
  return {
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
    },
    upsertCharacter(input: CharacterSummary & { campaignId: string }) {
      db.prepare(`
        INSERT INTO characters (id, campaign_id, name, level, hp_current, hp_max)
        VALUES (@id, @campaignId, @name, @level, @hpCurrent, @hpMax)
        ON CONFLICT(id) DO UPDATE SET
          campaign_id = excluded.campaign_id,
          name = excluded.name,
          level = excluded.level,
          hp_current = excluded.hp_current,
          hp_max = excluded.hp_max
      `).run(input);
    },
    listCharacterSummaries(campaignId: string): CharacterSummary[] {
      return db
        .prepare(
          `SELECT id, name, level, hp_current AS hpCurrent, hp_max AS hpMax
           FROM characters WHERE campaign_id = ?
           ORDER BY name, id`
        )
        .all(campaignId) as CharacterSummary[];
    }
  };
}
