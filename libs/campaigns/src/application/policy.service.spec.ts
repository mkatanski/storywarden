import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { createDatabase, DatabaseOptions, runMigrations } from '@storywarden/core/database';
import type { SessionContext } from '@storywarden/shared/domain';
import { SqliteCampaignRepository } from '../infrastructure/persistence/sqlite-campaign.repository';
import { SqlitePolicyVersionRepository } from '../infrastructure/persistence/sqlite-policy-version.repository';
import { DrizzleEventLogRepository } from '@storywarden/audit/testing';
import { PolicyService } from './policy.service';
import { loadCampaignPolicy } from '../infrastructure/campaign-policy.loader';
import { FileSystemCampaignPolicyFiles } from '../infrastructure/file-system-campaign-policy-files';
import { gameDatabaseOn, drizzleDatabaseOn } from '@storywarden/core/testing';

const tempDirs: string[] = [];

async function createTempDir() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'codex-dm-policy-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('PolicyService', () => {
  it('writes a draft version, diffs it, and activates it', async () => {
    const dataDir = await createTempDir();
    const dataFile = path.join(dataDir, 'codex-dm.sqlite');
    const db = createDatabase(dataFile);
    runMigrations(db);
    const database = gameDatabaseOn(db);
    const drizzle = drizzleDatabaseOn(db);

    const campaigns = new SqliteCampaignRepository(database);
    const policyVersions = new SqlitePolicyVersionRepository(database);
    const eventLog = new DrizzleEventLogRepository(drizzle);
    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0',
      locale: 'en',
      activePolicyVersion: 1
    });

    const campaignDir = path.join(dataDir, 'campaigns', campaignId);
    await fs.mkdir(path.join(campaignDir, 'policy'), { recursive: true });
    await fs.writeFile(
      path.join(campaignDir, 'policy', 'policy.v1.yaml'),
      `schemaVersion: 1
version: 1
engine:
  locale: en
  showDcs: false
  allowHiddenRolls: true
judgment:
  rollDisposition: standard
  failForward: off
  informationGenerosity: medium
  retreatSafetyValve: soft
  rewardCadence: standard
tone:
  narrationDensity: balanced
  npcWarmth: neutral
  kidSafetyLevel: standard
`,
      'utf8'
    );

    policyVersions.upsert({
      campaignId,
      version: 1,
      status: 'active',
      activatedAt: '2026-04-19T10:00:00.000Z'
    });

    const service = new PolicyService(
      campaigns,
      policyVersions,
      eventLog,
      new FileSystemCampaignPolicyFiles(new DatabaseOptions(dataFile))
    );
    const session: SessionContext = {
      campaignId,
      system: { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' },
      sessionId: 'session-1'
    };

    expect(service.showActivePolicy(session).version).toBe(1);

    const draft = service.setValue(session, 'judgment.failForward', 'strong');
    expect(draft.version).toBe(2);
    expect(draft.judgment.failForward).toBe('strong');

    const writtenDraft = loadCampaignPolicy({
      campaignDir: pathToFileURL(campaignDir),
      version: 2
    });

    expect(writtenDraft.judgment.failForward).toBe('strong');
    expect(service.diffVersions(session, 1, 2)).toEqual([
      {
        path: 'judgment.failForward',
        from: 'off',
        to: 'strong'
      }
    ]);

    const secondDraft = service.setValue(session, 'tone.npcWarmth', 'warm');
    expect(secondDraft.version).toBe(3);

    expect(
      loadCampaignPolicy({
        campaignDir: pathToFileURL(campaignDir),
        version: 2
      }).judgment.failForward
    ).toBe('strong');
    expect(
      loadCampaignPolicy({
        campaignDir: pathToFileURL(campaignDir),
        version: 3
      }).tone.npcWarmth
    ).toBe('warm');

    service.activateVersion(session, 2);

    expect(campaigns.get(campaignId)).toEqual(
      expect.objectContaining({
        activePolicyVersion: 2,
        locale: 'en'
      })
    );
    expect(policyVersions.listByCampaign(campaignId)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ version: 1, status: 'superseded' }),
        expect.objectContaining({ version: 2, status: 'active' }),
        expect.objectContaining({ version: 3, status: 'draft' })
      ])
    );
    expect(eventLog.listOwnerAudit('session-1').map((entry) => entry.payload)).toEqual([
      expect.objectContaining({
        changeKind: 'version_created',
        path: 'judgment.failForward',
        version: 2
      }),
      expect.objectContaining({
        changeKind: 'version_created',
        path: 'tone.npcWarmth',
        version: 3
      }),
      expect.objectContaining({
        changeKind: 'version_activated',
        version: 2
      })
    ]);
  });
});
