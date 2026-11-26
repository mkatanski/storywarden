import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import { expect } from '../../support/expect.js';
import { createLiveSession } from '../../../src/app/bootstrap.js';
import { createDatabase, runMigrations } from '../../../src/db/database.js';
import { buildDefaultCampaignPolicyFileContents } from '../../../src/policy/default-policy.js';
import { createCanonRepository } from '../../../src/db/repositories/canon-repository.js';
import { createCampaignRepository } from '../../../src/db/repositories/campaign-repository.js';
import { promiseTry } from '../../../src/core/promise-try.js';
import { cleanupTempDirs, createTempDir, createCapabilityEnabledRepoSystem } from './support.js';

afterEach(cleanupTempDirs);

describe('createLiveSession', () => {
  it('hydrates a live session from the policy locale even when the campaign locale differs', async () => {
    const dataDir = await createTempDir();
    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    const campaigns = createCampaignRepository(db);
    const campaignId = 'campaign-pl';

    campaigns.ensure({
      id: campaignId,
      name: 'Pinned Campaign',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0',
      locale: 'en',
      activePolicyVersion: 2
    });

    await fs.mkdir(path.join(dataDir, 'campaigns', campaignId, 'policy'), {
      recursive: true
    });
    await fs.writeFile(
      path.join(dataDir, 'campaigns', campaignId, 'policy', 'policy.v2.yaml'),
      `schemaVersion: 1
version: 2
engine:
  locale: pl
  showDcs: false
  allowHiddenRolls: true
judgment:
  rollDisposition: standard
  failForward: soft
  informationGenerosity: medium
  retreatSafetyValve: soft
  rewardCadence: standard
tone:
  narrationDensity: rich
  npcWarmth: warm
  kidSafetyLevel: cautious
`,
      'utf8'
    );

    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        campaignId,
        runNarration: (_input, context) =>
          promiseTry(() => {
            expect(context.enginePolicy).toEqual({
              locale: 'pl',
              showDcs: false,
              allowHiddenRolls: true
            });
            expect(context.policySummary).toEqual({
              version: 2,
              rollDisposition: 'standard',
              failForward: 'soft',
              informationGenerosity: 'medium',
              retreatSafetyValve: 'soft',
              rewardCadence: 'standard',
              narrationDensity: 'rich',
              npcWarmth: 'warm',
              kidSafetyLevel: 'cautious'
            });
            expect(context.promptBundle.gm_contract).toContain('Jestes');
            expect(context.contextPacket.enginePolicy).toEqual({
              locale: 'pl',
              showDcs: false,
              allowHiddenRolls: true
            });
            expect(context.contextPacket.policySummary).toEqual({
              version: 2,
              rollDisposition: 'standard',
              failForward: 'soft',
              informationGenerosity: 'medium',
              retreatSafetyValve: 'soft',
              rewardCadence: 'standard',
              narrationDensity: 'rich',
              npcWarmth: 'warm',
              kidSafetyLevel: 'cautious'
            });
            return 'ok';
          })
      }
    );

    await expect(session.handleInput('Ruszam w las.')).resolves.toEqual({ output: 'ok' });
  });

  it('rejects an existing campaign when its pinned policy file is missing', async () => {
    const dataDir = await createTempDir();
    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    const campaigns = createCampaignRepository(db);
    const campaignId = 'campaign-missing-policy';

    campaigns.ensure({
      id: campaignId,
      name: 'Pinned Campaign',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0',
      locale: 'pl',
      activePolicyVersion: 2
    });

    expect(() =>
      createLiveSession(
        {
          OPENAI_API_KEY: 'test-key',
          CODEX_DM_DATA_DIR: dataDir
        },
        {
          campaignId
        }
      )
    ).toThrowError(/policy\.v2\.yaml/);
  });

  it('rejects campaign system module ids that escape the systems root during bootstrap', async () => {
    const dataDir = await createTempDir();
    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    const campaigns = createCampaignRepository(db);
    const campaignId = 'campaign-escape';

    campaigns.ensure({
      id: campaignId,
      name: 'Escaping Campaign',
      playMode: 'solo',
      systemModuleId: '../../outside',
      systemModuleVersion: '0.2.0',
      locale: 'en',
      activePolicyVersion: 1
    });

    expect(() =>
      createLiveSession(
        {
          OPENAI_API_KEY: 'test-key',
          CODEX_DM_DATA_DIR: dataDir
        },
        {
          campaignId
        }
      )
    ).toThrowError(/escapes systems root/);
  });

  it('rejects campaign ids that are not a single safe path segment', async () => {
    const dataDir = await createTempDir();

    expect(() =>
      createLiveSession(
        {
          OPENAI_API_KEY: 'test-key',
          CODEX_DM_DATA_DIR: dataDir
        },
        {
          campaignId: '../escape'
        }
      )
    ).toThrowError(/campaignId must be a single safe path segment/);
  });

  it('fails fast when an enabled advancement-derived-state system has no lookup wiring', async () => {
    const dataDir = await createTempDir();
    const dataFile = path.join(dataDir, 'codex-dm.sqlite');
    const db = createDatabase(dataFile);
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const campaignId = 'campaign-derived-state';
    const { systemId, systemVersion } = await createCapabilityEnabledRepoSystem();

    campaigns.ensure({
      id: campaignId,
      name: 'Derived State Campaign',
      playMode: 'solo',
      systemModuleId: systemId,
      systemModuleVersion: systemVersion,
      locale: 'en',
      activePolicyVersion: 1
    });
    await fs.mkdir(path.join(dataDir, 'campaigns', campaignId, 'policy'), {
      recursive: true
    });
    await fs.writeFile(
      path.join(dataDir, 'campaigns', campaignId, 'policy', 'policy.v1.yaml'),
      buildDefaultCampaignPolicyFileContents({
        locale: 'en',
        version: 1
      }),
      'utf8'
    );

    expect(() =>
      createLiveSession(
        {
          OPENAI_API_KEY: 'test-key',
          CODEX_DM_DATA_DIR: dataDir
        },
        {
          campaignId
        }
      )
    ).toThrowError(/advancementDerivedStateLookup is required/);
  });

  it('generates campaign drafts from the live terminal session and promotes them to canon', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        generateDraft: ({ theme, playMode }) =>
          promiseTry(() => ({
            slug: 'bell-of-tides',
            title: `The Bell of Tides (${playMode})`,
            synopsis: `Built from ${theme}.`
          })),
        runNarration: (input) => promiseTry(() => `Narrated: ${input}`)
      }
    );

    const result = await session.handleInput('/campaign mysterious ruins');

    expect(result.output).toContain('Campaign drafted: The Bell of Tides (solo)');
    await expect(
      fs.readFile(
        path.join(dataDir, 'campaigns', 'default-campaign', 'bell-of-tides', 'campaign.md'),
        'utf8'
      )
    ).resolves.toBe('# The Bell of Tides (solo)\n\nBuilt from mysterious ruins.\n');

    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    const canon = createCanonRepository(db);

    expect(canon.listByCampaign('default-campaign')).toEqual([
      expect.objectContaining({
        kind: 'campaign_draft',
        title: 'The Bell of Tides (solo)'
      })
    ]);
  });

  it('activates a policy version for the next turn rather than the current one', async () => {
    const dataDir = await createTempDir();
    const seenVersions: number[] = [];
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: (_input, context) =>
          promiseTry(() => {
            seenVersions.push((context.policySummary as { version: number }).version);
            return 'ok';
          })
      }
    );

    await session.handleInput('First turn.');
    await session.handleInput('/policy set judgment.failForward strong');
    await session.handleInput('/policy activate 2');
    await session.handleInput('Second turn.');

    expect(seenVersions).toEqual([1, 2]);
  });

  it('shows the active policy as a compact summary', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession({
      OPENAI_API_KEY: 'test-key',
      CODEX_DM_DATA_DIR: dataDir
    });

    const result = await session.handleInput('/policy show');

    expect(result.output).toContain('Policy v1 (active):');
    expect(result.output).toContain('"version": 1');
    expect(result.output).toContain('"enginePolicy"');
    expect(result.output).toContain('"locale": "en"');
    expect(result.output).toContain('"showDcs": false');
    expect(result.output).toContain('"allowHiddenRolls": true');
    expect(result.output).toContain('"policySummary"');
    expect(result.output).not.toContain('"summary"');
  });

  it('stores campaign drafts in campaign-specific directories', async () => {
    const dataDir = await createTempDir();
    const sharedDraft = ({ playMode }: { theme: string; playMode: string }) =>
      promiseTry(() => ({
        slug: 'shared-slug',
        title: `Shared Draft (${playMode})`,
        synopsis: 'A shared story seed.'
      }));
    const firstSession = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        campaignId: 'campaign-a',
        generateDraft: sharedDraft,
        runNarration: (input) => promiseTry(() => `Narrated: ${input}`)
      }
    );
    const secondSession = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        campaignId: 'campaign-b',
        generateDraft: sharedDraft,
        runNarration: (input) => promiseTry(() => `Narrated: ${input}`)
      }
    );

    await expect(firstSession.handleInput('/campaign shared theme')).resolves.toMatchObject({
      output: 'Campaign drafted: Shared Draft (solo)'
    });
    await expect(secondSession.handleInput('/campaign shared theme')).resolves.toMatchObject({
      output: 'Campaign drafted: Shared Draft (solo)'
    });
    await expect(
      fs.readFile(
        path.join(dataDir, 'campaigns', 'campaign-a', 'shared-slug', 'campaign.md'),
        'utf8'
      )
    ).resolves.toBe('# Shared Draft (solo)\n\nA shared story seed.\n');
    await expect(
      fs.readFile(
        path.join(dataDir, 'campaigns', 'campaign-b', 'shared-slug', 'campaign.md'),
        'utf8'
      )
    ).resolves.toBe('# Shared Draft (solo)\n\nA shared story seed.\n');
  });
});
