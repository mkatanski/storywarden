import { describe, expect, it } from 'vitest';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import { gameDatabaseOn, drizzleDatabaseOn } from '@storywarden/core/testing';
import { DrizzleCampaignRepository } from './drizzle-campaign.repository';
import { SqliteCharacterRepository } from '@storywarden/characters/testing';
import { DrizzleSessionRepository } from './drizzle-session.repository';

describe('game repositories', () => {
  it('stores runtime characters with module-owned sheets and derived cache', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const database = gameDatabaseOn(db);
    const drizzle = drizzleDatabaseOn(db);

    const campaigns = new DrizzleCampaignRepository(drizzle);
    const sessions = new DrizzleSessionRepository(drizzle);
    const characters = new SqliteCharacterRepository(database);

    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0'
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

  it('rejects orphan sessions and characters', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const database = gameDatabaseOn(db);
    const drizzle = drizzleDatabaseOn(db);

    const sessions = new DrizzleSessionRepository(drizzle);
    const characters = new SqliteCharacterRepository(database);

    expect(() =>
      sessions.create({
        campaignId: 'missing_campaign',
        title: 'Session 1'
      })
    ).toThrow();

    expect(() => {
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
      });
    }).toThrow();
  });
});
