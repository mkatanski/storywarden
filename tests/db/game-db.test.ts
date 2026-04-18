import { describe, expect, it } from 'vitest';
import { createDatabase, runMigrations } from '../../src/db/database.js';
import { createCampaignRepository } from '../../src/db/repositories/campaign-repository.js';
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

  it('creates campaigns, sessions, and character summaries', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const sessions = createSessionRepository(db);

    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo'
    });

    const sessionId = sessions.create({
      campaignId,
      title: 'Session 1'
    });

    sessions.upsertCharacter({
      id: 'pc_1',
      campaignId,
      name: 'Nim',
      level: 1,
      hpCurrent: 10,
      hpMax: 10
    });

    expect(campaigns.get(campaignId)?.name).toBe('Ashfall');
    expect(sessions.get(sessionId)?.campaignId).toBe(campaignId);
    expect(campaigns.get('missing')).toBeNull();
    expect(sessions.get('missing')).toBeNull();
    expect(sessions.listCharacterSummaries(campaignId)).toEqual([
      { id: 'pc_1', name: 'Nim', level: 1, hpCurrent: 10, hpMax: 10 }
    ]);
  });

  it('rejects orphan sessions and characters', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);

    const sessions = createSessionRepository(db);

    expect(() =>
      sessions.create({
        campaignId: 'missing_campaign',
        title: 'Session 1'
      })
    ).toThrow();

    expect(() =>
      sessions.upsertCharacter({
        id: 'pc_orphan',
        campaignId: 'missing_campaign',
        name: 'Nim',
        level: 1,
        hpCurrent: 10,
        hpMax: 10
      })
    ).toThrow();
  });
});
