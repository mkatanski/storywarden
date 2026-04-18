import { describe, expect, it } from 'vitest';
import { createDatabase, runMigrations } from '../../src/db/database.js';
import { createCampaignRepository } from '../../src/db/repositories/campaign-repository.js';
import { createCharacterRepository } from '../../src/db/repositories/character-repository.js';
import { createSessionRepository } from '../../src/db/repositories/session-repository.js';

describe('game repositories', () => {
  it('stores system module pinning and locale on campaigns', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const campaigns = createCampaignRepository(db);

    campaigns.ensure({
      id: 'camp-1',
      name: 'Local Campaign',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0',
      locale: 'pl',
      activePolicyVersion: 1
    });

    expect(campaigns.get('camp-1')).toEqual(
      expect.objectContaining({
        systemModuleId: 'example-fantasy',
        systemModuleVersion: '0.2.0',
        locale: 'pl',
        activePolicyVersion: 1
      })
    );
  });

  it('stores runtime characters with module-owned sheets and derived cache', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const sessions = createSessionRepository(db);
    const characters = createCharacterRepository(db);

    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo'
    });

    const sessionId = sessions.create({
      campaignId,
      title: 'Session 1'
    });

    characters.upsert({
      id: 'pc_1',
      campaignId,
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0',
      kind: 'player',
      sheetVersion: 1,
      sourceLibraryId: 'example-fantasy/apprentice-scout',
      moduleSheet: {
        identity: { name: 'Nim', archetype: 'Scout' },
        narrative: { origin: 'Road warden camp' },
        mechanics: { core: { focus: 'awareness' } },
        resources: { stamina: { current: 6, max: 6 } }
      },
      derivedCache: {
        displayName: 'Nim',
        summary: ['Scout', 'Road warden camp']
      }
    });

    expect(campaigns.get(campaignId)?.name).toBe('Ashfall');
    expect(sessions.get(sessionId)?.campaignId).toBe(campaignId);
    expect(campaigns.get('missing')).toBeNull();
    expect(sessions.get('missing')).toBeNull();
    expect(characters.get('pc_1')).toEqual(
      expect.objectContaining({
        id: 'pc_1',
        campaignId,
        systemModuleId: 'example-fantasy',
        systemModuleVersion: '0.2.0',
        kind: 'player',
        sheetVersion: 1,
        sourceLibraryId: 'example-fantasy/apprentice-scout',
        moduleSheet: {
          identity: { name: 'Nim', archetype: 'Scout' },
          narrative: { origin: 'Road warden camp' },
          mechanics: { core: { focus: 'awareness' } },
          resources: { stamina: { current: 6, max: 6 } }
        },
        derivedCache: {
          displayName: 'Nim',
          summary: ['Scout', 'Road warden camp']
        }
      })
    );
    expect(characters.listByCampaign(campaignId)).toEqual([{ id: 'pc_1' }]);
    expect(characters.listSummaries(campaignId)).toEqual([
      {
        id: 'pc_1',
        kind: 'player',
        displayName: 'Nim',
        summary: ['Scout', 'Road warden camp'],
        sourceLibraryId: 'example-fantasy/apprentice-scout'
      }
    ]);
  });

  it('keeps legacy characters visible through the runtime summary path', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const characters = createCharacterRepository(db);

    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo'
    });

    db.prepare(
      `
        INSERT INTO characters (id, campaign_id, name, level, hp_current, hp_max)
        VALUES (?, ?, ?, ?, ?, ?)
      `
    ).run('legacy_pc_1', campaignId, 'Nim', 1, 10, 10);

    expect(characters.listSummaries(campaignId)).toEqual([
      {
        id: 'legacy_pc_1',
        kind: 'legacy',
        displayName: 'Nim',
        summary: ['Level 1', 'HP 10/10']
      }
    ]);
  });

  it('returns runtime and legacy characters together in mixed campaigns', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const characters = createCharacterRepository(db);

    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo'
    });

    characters.upsert({
      id: 'pc_runtime',
      campaignId,
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0',
      kind: 'player',
      sheetVersion: 1,
      moduleSheet: {
        identity: { name: 'Nim', archetype: 'Scout' },
        narrative: { origin: 'Road warden camp' },
        mechanics: { core: { focus: 'awareness' } },
        resources: { stamina: { current: 6, max: 6 } }
      },
      derivedCache: {
        displayName: 'Nim',
        summary: ['Scout']
      }
    });

    db.prepare(
      `
        INSERT INTO characters (id, campaign_id, name, level, hp_current, hp_max)
        VALUES (?, ?, ?, ?, ?, ?)
      `
    ).run('pc_legacy', campaignId, 'Mira', 2, 8, 12);

    expect(characters.listByCampaign(campaignId)).toEqual([
      { id: 'pc_runtime' },
      { id: 'pc_legacy' }
    ]);

    expect(characters.listSummaries(campaignId)).toEqual([
      {
        id: 'pc_runtime',
        kind: 'player',
        displayName: 'Nim',
        summary: ['Scout'],
        sourceLibraryId: undefined
      },
      {
        id: 'pc_legacy',
        kind: 'legacy',
        displayName: 'Mira',
        summary: ['Level 2', 'HP 8/12']
      }
    ]);
  });

  it('prefers runtime characters over legacy duplicates', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const characters = createCharacterRepository(db);

    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo'
    });

    characters.upsert({
      id: 'pc_1',
      campaignId,
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0',
      kind: 'player',
      sheetVersion: 1,
      moduleSheet: {
        identity: { name: 'Nim', archetype: 'Scout' },
        narrative: { origin: 'Road warden camp' },
        mechanics: { core: { focus: 'awareness' } },
        resources: { stamina: { current: 6, max: 6 } }
      },
      derivedCache: {
        displayName: 'Nim',
        summary: ['Scout']
      }
    });

    db.prepare(
      `
        INSERT INTO characters (id, campaign_id, name, level, hp_current, hp_max)
        VALUES (?, ?, ?, ?, ?, ?)
      `
    ).run('pc_1', campaignId, 'Old Nim', 1, 10, 10);

    expect(characters.listByCampaign(campaignId)).toEqual([{ id: 'pc_1' }]);
    expect(characters.listSummaries(campaignId)).toEqual([
      {
        id: 'pc_1',
        kind: 'player',
        displayName: 'Nim',
        summary: ['Scout'],
        sourceLibraryId: undefined
      }
    ]);
  });

  it('rejects orphan sessions and characters', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);

    const sessions = createSessionRepository(db);
    const characters = createCharacterRepository(db);

    expect(() =>
      sessions.create({
        campaignId: 'missing_campaign',
        title: 'Session 1'
      })
    ).toThrow();

    expect(() =>
      characters.upsert({
        id: 'pc_orphan',
        campaignId: 'missing_campaign',
        systemModuleId: 'example-fantasy',
        systemModuleVersion: '0.2.0',
        kind: 'player',
        sheetVersion: 1,
        moduleSheet: {
          identity: { name: 'Nim', archetype: 'Scout' },
          narrative: { origin: 'Road warden camp' },
          mechanics: { core: { focus: 'awareness' } },
          resources: { stamina: { current: 6, max: 6 } }
        }
      })
    ).toThrow();
  });
});
