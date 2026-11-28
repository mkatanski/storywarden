import { describe, expect, it } from 'vitest';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import { gameDatabaseOn, drizzleDatabaseOn } from '@storywarden/core/testing';
import { DrizzleCampaignRepository } from './drizzle-campaign.repository';
import { SqliteCharacterRepository } from '@storywarden/characters/testing';
import { DrizzleSessionRepository } from './drizzle-session.repository';

// Repositories check every row they read against a schema, so a column that holds something the
// row type does not allow fails at the query, naming it, instead of later in the caller.
function seedCampaign() {
  const db = createDatabase(':memory:');
  runMigrations(db);
  const database = gameDatabaseOn(db);
  const drizzle = drizzleDatabaseOn(db);
  const campaigns = new DrizzleCampaignRepository(drizzle);
  const campaignId = campaigns.create({
    name: 'Ashfall',
    playMode: 'solo',
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0'
  });

  return { db, database, drizzle, campaigns, campaignId };
}

describe('repository row parsing', () => {
  it('rejects a campaign row whose play mode is not a known one', () => {
    const { db, campaigns, campaignId } = seedCampaign();

    db.prepare(`UPDATE campaigns SET play_mode = 'chaos' WHERE id = ?`).run(campaignId);

    expect(() => campaigns.get(campaignId)).toThrow(
      /Unexpected campaign row read from the database[\s\S]*playMode/
    );
    expect(() => campaigns.list()).toThrow(
      /Unexpected campaign row read from the database[\s\S]*playMode/
    );
  });

  it('rejects a stored scene state that is missing fields', () => {
    const { db, drizzle, campaignId } = seedCampaign();
    const sessions = new DrizzleSessionRepository(drizzle);
    const sessionId = sessions.create({ campaignId, title: 'Session 1' });

    db.prepare('INSERT INTO session_scene_state (session_id, scene_state_json) VALUES (?, ?)').run(
      sessionId,
      JSON.stringify({ locationId: 'camp', title: 'At Camp' })
    );

    expect(() => sessions.getSceneState(sessionId)).toThrow(
      new RegExp(`Invalid scene_state_json stored for session ${sessionId}:[\\s\\S]*summary`)
    );
  });

  it('rejects a runtime character whose module sheet is not a JSON object', () => {
    const { db, database, campaignId } = seedCampaign();
    const characters = new SqliteCharacterRepository(database);

    characters.upsert({
      id: 'pc_1',
      campaignId,
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0',
      kind: 'player',
      sheetVersion: 1,
      moduleSheet: {}
    });
    db.prepare(
      `UPDATE runtime_characters SET module_sheet_json = '[1, 2]' WHERE id = 'pc_1'`
    ).run();

    expect(() => characters.get('pc_1')).toThrow(
      /Invalid module_sheet_json stored for runtime character pc_1/
    );
  });
});
