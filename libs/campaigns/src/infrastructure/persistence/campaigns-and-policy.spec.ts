import { describe, expect, it } from 'vitest';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import { DrizzleCampaignRepository } from './drizzle-campaign.repository';
import { DrizzlePolicyVersionRepository } from './drizzle-policy-version.repository';
import { DrizzleSessionRepository } from './drizzle-session.repository';
import { drizzleDatabaseOn } from '@storywarden/core/testing';

describe('campaign, policy version and session repositories', () => {
  it('stores system module pinning and locale on campaigns', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const drizzle = drizzleDatabaseOn(db);
    const campaigns = new DrizzleCampaignRepository(drizzle);
    const policyVersions = new DrizzlePolicyVersionRepository(drizzle);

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

    expect(policyVersions.listByCampaign('camp-1')).toEqual([
      expect.objectContaining({
        campaignId: 'camp-1',
        version: 1,
        status: 'active'
      })
    ]);
  });

  it.each(['ensure', 'create'] as const)(
    'leaves no campaign row when %s fails to seed the policy version',
    (method) => {
      const db = createDatabase(':memory:');
      runMigrations(db);
      const campaigns = new DrizzleCampaignRepository(drizzleDatabaseOn(db));

      db.exec(
        `CREATE TRIGGER fail_policy_seed BEFORE INSERT ON campaign_policy_versions
         BEGIN
           SELECT RAISE(ABORT, 'policy seed failed');
         END`
      );

      expect(() =>
        campaigns[method]({
          id: 'camp-1',
          name: 'Local Campaign',
          playMode: 'solo',
          systemModuleId: 'example-fantasy',
          systemModuleVersion: '0.2.0'
        })
      ).toThrow('policy seed failed');
      expect(campaigns.list()).toEqual([]);
    }
  );

  it('activates a policy version, pointing the campaign at it with the locale of its policy', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const drizzle = drizzleDatabaseOn(db);

    const campaigns = new DrizzleCampaignRepository(drizzle);
    const policyVersions = new DrizzlePolicyVersionRepository(drizzle);

    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0',
      activePolicyVersion: 1
    });

    policyVersions.upsert({
      campaignId,
      version: 2,
      status: 'draft'
    });

    policyVersions.activate({
      campaignId,
      version: 2,
      activatedAt: '2026-04-19T11:00:00.000Z',
      locale: 'pl'
    });

    expect(campaigns.get(campaignId)).toEqual(
      expect.objectContaining({
        activePolicyVersion: 2,
        locale: 'pl'
      })
    );
    expect(policyVersions.listByCampaign(campaignId)).toEqual([
      expect.objectContaining({
        version: 1,
        status: 'superseded'
      }),
      expect.objectContaining({
        version: 2,
        status: 'active',
        activatedAt: '2026-04-19T11:00:00.000Z'
      })
    ]);

    policyVersions.upsert({
      campaignId,
      version: 3,
      status: 'draft'
    });

    policyVersions.activate({
      campaignId,
      version: 3,
      activatedAt: '2026-04-19T12:00:00.000Z',
      locale: 'en'
    });

    expect(campaigns.get(campaignId)).toEqual(
      expect.objectContaining({
        activePolicyVersion: 3,
        locale: 'en'
      })
    );
    expect(policyVersions.listByCampaign(campaignId)).toEqual([
      expect.objectContaining({
        version: 1,
        status: 'superseded'
      }),
      expect.objectContaining({
        version: 2,
        status: 'superseded'
      }),
      expect.objectContaining({
        version: 3,
        status: 'active',
        activatedAt: '2026-04-19T12:00:00.000Z'
      })
    ]);

    expect(() => {
      policyVersions.upsert({
        campaignId,
        version: 3,
        status: 'draft'
      });
    }).toThrow(/active policy version/i);
  });

  it('keeps a single active policy version and rejects missing activation targets', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const drizzle = drizzleDatabaseOn(db);

    const campaigns = new DrizzleCampaignRepository(drizzle);
    const policyVersions = new DrizzlePolicyVersionRepository(drizzle);

    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0',
      activePolicyVersion: 1
    });

    policyVersions.upsert({
      campaignId,
      version: 1,
      status: 'active',
      activatedAt: '2026-04-19T10:00:00.000Z'
    });

    policyVersions.upsert({
      campaignId,
      version: 2,
      status: 'active',
      activatedAt: '2026-04-19T11:00:00.000Z'
    });

    expect(policyVersions.listByCampaign(campaignId)).toEqual([
      expect.objectContaining({
        version: 1,
        status: 'superseded'
      }),
      expect.objectContaining({
        version: 2,
        status: 'active'
      })
    ]);

    expect(() => {
      policyVersions.activate({
        campaignId,
        version: 3,
        activatedAt: '2026-04-19T12:00:00.000Z',
        locale: 'pl'
      });
    }).toThrow(`Cannot activate missing policy version 3 for campaign ${campaignId}`);
  });

  it('rejects an activation for a missing campaign or a missing lifecycle row, changing nothing', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const drizzle = drizzleDatabaseOn(db);

    const campaigns = new DrizzleCampaignRepository(drizzle);
    const policyVersions = new DrizzlePolicyVersionRepository(drizzle);

    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0',
      activePolicyVersion: 1
    });
    const activatedAt = '2026-04-19T12:00:00.000Z';

    expect(() => {
      policyVersions.activate({
        campaignId: 'missing-campaign',
        version: 1,
        activatedAt,
        locale: 'pl'
      });
    }).toThrow('Cannot activate missing policy version 1 for campaign missing-campaign');

    expect(() => {
      policyVersions.activate({ campaignId, version: 2, activatedAt, locale: 'pl' });
    }).toThrow(`Cannot activate missing policy version 2 for campaign ${campaignId}`);

    expect(campaigns.get(campaignId)).toEqual(
      expect.objectContaining({
        activePolicyVersion: 1,
        locale: 'en'
      })
    );
    expect(policyVersions.listByCampaign(campaignId)).toEqual([
      expect.objectContaining({
        version: 1,
        status: 'active'
      })
    ]);
  });

  it('rolls the lifecycle rows back when the campaign row of an activation cannot be written', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const drizzle = drizzleDatabaseOn(db);

    const campaigns = new DrizzleCampaignRepository(drizzle);
    const policyVersions = new DrizzlePolicyVersionRepository(drizzle);

    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0',
      activePolicyVersion: 1
    });
    policyVersions.upsert({ campaignId, version: 2, status: 'draft' });

    db.exec(
      `CREATE TRIGGER fail_campaign_locale BEFORE UPDATE OF locale ON campaigns
       BEGIN
         SELECT RAISE(ABORT, 'campaign update failed');
       END`
    );

    expect(() => {
      policyVersions.activate({
        campaignId,
        version: 2,
        activatedAt: '2026-04-19T12:00:00.000Z',
        locale: 'pl'
      });
    }).toThrow('campaign update failed');
    expect(campaigns.get(campaignId)).toEqual(
      expect.objectContaining({
        activePolicyVersion: 1,
        locale: 'en'
      })
    );
    expect(policyVersions.listByCampaign(campaignId)).toEqual([
      expect.objectContaining({
        version: 1,
        status: 'active'
      }),
      expect.objectContaining({
        version: 2,
        status: 'draft',
        activatedAt: null
      })
    ]);
  });

  it('lists campaigns and enforces one open session per campaign', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const drizzle = drizzleDatabaseOn(db);

    const campaigns = new DrizzleCampaignRepository(drizzle);
    const sessions = new DrizzleSessionRepository(drizzle);

    const ashfallId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0',
      activePolicyVersion: 1
    });
    const tidewatchId = campaigns.create({
      name: 'Tidewatch',
      playMode: 'mixed',
      systemModuleId: 'reference-adventure',
      systemModuleVersion: '0.1.0',
      activePolicyVersion: 1
    });

    db.prepare('UPDATE campaigns SET created_at = ? WHERE id = ?').run(
      '2026-04-19 08:00:00',
      ashfallId
    );
    db.prepare('UPDATE campaigns SET created_at = ? WHERE id = ?').run(
      '2026-04-19 09:00:00',
      tidewatchId
    );

    const openAshfallSessionId = sessions.create({
      campaignId: ashfallId,
      title: 'Session 1'
    });

    expect(sessions.get(openAshfallSessionId)).toEqual(
      expect.objectContaining({
        id: openAshfallSessionId,
        campaignId: ashfallId,
        title: 'Session 1',
        status: 'open',
        closedAt: null
      })
    );

    expect(() =>
      sessions.create({
        campaignId: ashfallId,
        title: 'Session 2'
      })
    ).toThrow(/open session/i);

    sessions.close(openAshfallSessionId);

    const secondAshfallSessionId = sessions.create({
      campaignId: ashfallId,
      title: 'Session 2'
    });
    sessions.create({
      campaignId: tidewatchId,
      title: 'Session 1'
    });

    expect(campaigns.list()).toEqual([
      expect.objectContaining({
        id: tidewatchId,
        name: 'Tidewatch',
        playMode: 'mixed',
        systemModuleId: 'reference-adventure',
        systemModuleVersion: '0.1.0'
      }),
      expect.objectContaining({
        id: ashfallId,
        name: 'Ashfall',
        playMode: 'solo',
        systemModuleId: 'example-fantasy',
        systemModuleVersion: '0.2.0'
      })
    ]);

    expect(sessions.getLatestOpenByCampaign(ashfallId)).toEqual(
      expect.objectContaining({
        id: secondAshfallSessionId,
        title: 'Session 2',
        status: 'open'
      })
    );
    expect(sessions.listByCampaign(ashfallId).map((session) => session.status)).toEqual([
      'open',
      'closed'
    ]);
  });
});
