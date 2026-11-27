import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import { expect } from '../../support/expect.js';
import { createLiveSession } from '#use-cases/bootstrap.js';
import { createDatabase, runMigrations } from '#infra/db/database.js';
import { buildDefaultCampaignPolicyFileContents } from '#domains/campaign/policy/default-policy.js';
import { createCanonRepository } from '#domains/campaign/canon-repository.js';
import { createCampaignRepository } from '#domains/campaign/campaign-repository.js';
import { promiseTry } from '#shared/promise-try.js';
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

    await expect(session.runGmTurn('Ruszam w las.')).resolves.toEqual({ text: 'ok' });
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

  it('rejects session ids that are not a single safe path segment before opening storage', async () => {
    const dataDir = await createTempDir();

    expect(() =>
      createLiveSession(
        {
          OPENAI_API_KEY: 'test-key',
          CODEX_DM_DATA_DIR: dataDir
        },
        {
          sessionId: '../escape'
        }
      )
    ).toThrowError(/sessionId must be a single safe path segment/);
    await expect(fs.access(path.join(dataDir, 'codex-dm.sqlite'))).rejects.toThrow();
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

  it('drafts a campaign from the live session, promotes it to canon and records campaign_drafted', async () => {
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

    const draftFile = path.join(
      dataDir,
      'campaigns',
      'default-campaign',
      'bell-of-tides',
      'campaign.md'
    );
    const result = await session.draftCampaign('mysterious ruins');

    expect(result).toEqual({
      title: 'The Bell of Tides (solo)',
      slug: 'bell-of-tides',
      files: [draftFile],
      canonPromoted: true,
      canonEntryId: expect.any(String)
    });
    await expect(fs.readFile(draftFile, 'utf8')).resolves.toBe(
      '# The Bell of Tides (solo)\n\nBuilt from mysterious ruins.\n'
    );

    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    const canon = createCanonRepository(db);

    expect(canon.listByCampaign('default-campaign')).toEqual([
      expect.objectContaining({
        id: result.canonEntryId,
        kind: 'campaign_draft',
        title: 'The Bell of Tides (solo)'
      })
    ]);
    expect(session.listEvents(20).filter((event) => event.kind === 'campaign_drafted')).toEqual([
      expect.objectContaining({
        payload: {
          canonEntryId: result.canonEntryId,
          canonPromoted: true,
          files: [draftFile],
          slug: 'bell-of-tides',
          theme: 'mysterious ruins',
          title: 'The Bell of Tides (solo)'
        }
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

    await session.runGmTurn('First turn.');
    expect(session.policy.set('judgment.failForward', 'strong')).toEqual({ version: 2 });
    expect(session.policy.diff(1, 2)).toEqual([
      { path: 'judgment.failForward', from: 'off', to: 'strong' }
    ]);
    expect(session.policy.activate(2)).toEqual({ version: 2 });
    await session.runGmTurn('Second turn.');

    expect(seenVersions).toEqual([1, 2]);
    expect(
      session
        .listEvents(20)
        .filter((event) => event.kind === 'policy_change')
        .map((event) => ({ payload: event.payload, visibility: event.visibility }))
    ).toEqual([
      {
        payload: { changeKind: 'version_created', path: 'judgment.failForward', version: 2 },
        visibility: 'owner_audit'
      },
      {
        payload: { changeKind: 'version_activated', version: 2 },
        visibility: 'owner_audit'
      }
    ]);
  });

  it('shows the active policy as a compact summary', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession({
      OPENAI_API_KEY: 'test-key',
      CODEX_DM_DATA_DIR: dataDir
    });

    expect(session.policy.show()).toEqual({
      version: 1,
      enginePolicy: {
        locale: 'en',
        showDcs: false,
        allowHiddenRolls: true
      },
      policySummary: {
        version: 1,
        rollDisposition: 'standard',
        failForward: 'off',
        informationGenerosity: 'medium',
        retreatSafetyValve: 'off',
        rewardCadence: 'standard',
        narrationDensity: 'balanced',
        npcWarmth: 'neutral',
        kidSafetyLevel: 'standard'
      }
    });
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

    await expect(firstSession.draftCampaign('shared theme')).resolves.toMatchObject({
      title: 'Shared Draft (solo)'
    });
    await expect(secondSession.draftCampaign('shared theme')).resolves.toMatchObject({
      title: 'Shared Draft (solo)'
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
