import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, it, vi } from 'vitest';
import { YAMLParseError } from 'yaml';
import { z } from 'zod';
import { expect } from '@storywarden/shared/testing';
import type { SessionContext } from '@storywarden/shared/domain';
import { PolicyActivatedEvent } from '../../domain/events/policy-activated.event';
import { PolicyVersionDraftedEvent } from '../../domain/events/policy-version-drafted.event';
import { loadCampaignPolicy } from '../../infrastructure/campaign-policy.loader';
import { closeCampaigns, openCampaigns } from '../../testing/campaigns-fixture';
import { DiffPolicyVersionsQuery } from '../queries/diff-policy-versions.query';
import { GetActivePolicyQuery } from '../queries/get-active-policy.query';
import { ActivatePolicyVersionCommand } from './activate-policy-version.command';
import { DraftPolicyVersionCommand } from './draft-policy-version.command';

afterEach(closeCampaigns);

const POLICY_V1 = `schemaVersion: 1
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
`;

const system = { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' };

/** What a locale may hold, as the shared locale rule describes it. */
const LOCALE_RULE =
  'a locale such as en or pt-BR, of at least 2 letters, digits, dots, underscores and hyphens, ' +
  'starting with a letter or a digit';

/**
 * The campaigns context with one campaign whose first policy version is active and written as a
 * file, and a session of it.
 */
async function openPolicyCampaign() {
  const fixture = await openCampaigns();
  const { campaigns, policyVersions, dataDir } = fixture;
  const campaignId = campaigns.create({
    name: 'Ashfall',
    playMode: 'solo',
    ...system,
    locale: 'en',
    activePolicyVersion: 1
  });
  const campaignDir = path.join(dataDir, 'campaigns', campaignId);

  await fs.mkdir(path.join(campaignDir, 'policy'), { recursive: true });
  await fs.writeFile(path.join(campaignDir, 'policy', 'policy.v1.yaml'), POLICY_V1, 'utf8');
  policyVersions.upsert({
    campaignId,
    version: 1,
    status: 'active',
    activatedAt: '2026-04-19T10:00:00.000Z'
  });

  const session: SessionContext = { campaignId, system, sessionId: 'session-1' };

  return { ...fixture, campaignId, campaignDir, session };
}

describe('the policy commands and queries', () => {
  it('write a draft version, diff it, and activate it', async () => {
    const {
      commandBus,
      queryBus,
      campaigns,
      policyVersions,
      eventLog,
      campaignId,
      campaignDir,
      session
    } = await openPolicyCampaign();

    expect((await queryBus.execute(new GetActivePolicyQuery(session))).version).toBe(1);

    const draft = await commandBus.execute(
      new DraftPolicyVersionCommand(session, 'judgment.failForward', 'strong', 'none')
    );
    expect(draft.version).toBe(2);
    expect(draft.judgment.failForward).toBe('strong');

    const writtenDraft = loadCampaignPolicy({
      campaignDir: pathToFileURL(campaignDir),
      version: 2
    });

    expect(writtenDraft.judgment.failForward).toBe('strong');
    await expect(queryBus.execute(new DiffPolicyVersionsQuery(session, 1, 2))).resolves.toEqual([
      {
        path: 'judgment.failForward',
        from: 'off',
        to: 'strong'
      }
    ]);

    const secondDraft = await commandBus.execute(
      new DraftPolicyVersionCommand(session, 'tone.npcWarmth', 'warm', 'none')
    );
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

    await commandBus.execute(new ActivatePolicyVersionCommand(session, 2, 'none'));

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

  it('publish the drafted and the activated version after their writes', async () => {
    const { commandBus, published, session, campaignId } = await openPolicyCampaign();

    await commandBus.execute(
      new DraftPolicyVersionCommand(session, 'tone.npcWarmth', 'warm', 'none')
    );
    await commandBus.execute(new ActivatePolicyVersionCommand(session, 2, 'none'));

    expect(published).toEqual([
      new PolicyVersionDraftedEvent(campaignId, 2),
      new PolicyActivatedEvent(campaignId, 2, 'en')
    ]);
  });

  it("activate a version, and set the campaign's locale from the version's policy file", async () => {
    const { commandBus, campaigns, policyVersions, published, session, campaignId } =
      await openPolicyCampaign();
    await commandBus.execute(new DraftPolicyVersionCommand(session, 'engine.locale', 'pl', 'none'));
    published.length = 0;

    await expect(
      commandBus.execute(new ActivatePolicyVersionCommand(session, 2, 'none'))
    ).resolves.toMatchObject({ version: 2, engine: { locale: 'pl' } });
    expect(campaigns.get(campaignId)).toMatchObject({ activePolicyVersion: 2, locale: 'pl' });
    expect(policyVersions.listByCampaign(campaignId)).toEqual([
      expect.objectContaining({ version: 1, status: 'superseded' }),
      expect.objectContaining({ version: 2, status: 'active' })
    ]);

    // Version 1's file names `en`, so activating it again sets the locale back.
    await commandBus.execute(new ActivatePolicyVersionCommand(session, 1, 'none'));
    expect(campaigns.get(campaignId)).toMatchObject({ activePolicyVersion: 1, locale: 'en' });
    expect(published).toEqual([
      new PolicyActivatedEvent(campaignId, 2, 'pl'),
      new PolicyActivatedEvent(campaignId, 1, 'en')
    ]);
  });

  it('refuse a change the policy cannot take, and write and publish nothing', async () => {
    const { commandBus, policyVersions, eventLog, published, session, campaignId, campaignDir } =
      await openPolicyCampaign();
    const draft = (pathExpression: string, rawValue: string) =>
      commandBus.execute(new DraftPolicyVersionCommand(session, pathExpression, rawValue, 'none'));

    await expect(draft('.', 'warm')).rejects.toThrow('Policy path cannot be empty');
    await expect(draft('version', '3')).rejects.toThrow('Policy path is read-only: version');
    await expect(draft('tone.loudness', 'high')).rejects.toThrow(
      'Invalid policy path: tone.loudness'
    );
    await expect(draft('tone.npcWarmth.level', 'high')).rejects.toThrow(
      'Invalid policy path: tone.npcWarmth.level'
    );
    // A value the schema refuses, or one that is not YAML, names the values the path takes, with
    // the schema's or the parser's error as its cause; a path no change may set is refused first.
    await expect(draft('tone.npcWarmth', 'scorching')).rejects.toMatchObject({
      name: 'InvalidPolicyChangeError',
      message: 'Invalid policy value for tone.npcWarmth; value is one of: cold, neutral, warm',
      path: null,
      cause: expect.any(z.ZodError)
    });
    await expect(draft('tone.npcWarmth', '{ warm')).rejects.toMatchObject({
      name: 'InvalidPolicyChangeError',
      message:
        'Invalid policy value for tone.npcWarmth: not valid YAML; value is one of: cold, neutral, ' +
        'warm',
      path: null,
      cause: expect.any(YAMLParseError)
    });
    // `~` and a comment read as null, which the schema refuses as any other value.
    await expect(draft('tone.npcWarmth', '~')).rejects.toThrow(
      'Invalid policy value for tone.npcWarmth; value is one of: cold, neutral, warm'
    );
    await expect(draft('engine.showDcs', '# none')).rejects.toThrow(
      'Invalid policy value for engine.showDcs; value is true or false'
    );
    await expect(draft('engine.showDcs', 'yes: [')).rejects.toThrow(
      'Invalid policy value for engine.showDcs: not valid YAML; value is true or false'
    );
    await expect(draft('tone.loudness', '{ warm')).rejects.toThrow(
      'Invalid policy path: tone.loudness'
    );

    expect(policyVersions.listByCampaign(campaignId).map((row) => row.version)).toEqual([1]);
    await expect(fs.readdir(path.join(campaignDir, 'policy'))).resolves.toEqual(['policy.v1.yaml']);
    expect(eventLog.listOwnerAudit('session-1')).toEqual([]);
    expect(published).toEqual([]);
  });

  it('refuse a draft whose locale is no single safe path segment, and write and publish nothing', async () => {
    const { commandBus, policyVersions, eventLog, published, session, campaignId, campaignDir } =
      await openPolicyCampaign();
    const draft = (pathExpression: string, rawValue: string) =>
      commandBus.execute(new DraftPolicyVersionCommand(session, pathExpression, rawValue, 'none'));

    await expect(draft('engine.locale', '../x')).rejects.toMatchObject({
      name: 'InvalidPolicyChangeError',
      message: `Invalid policy value for engine.locale; value is ${LOCALE_RULE}`,
      cause: expect.any(z.ZodError)
    });
    await expect(
      draft('engine', '{ locale: "..", showDcs: false, allowHiddenRolls: true }')
    ).rejects.toThrow(
      `Invalid policy value for engine; value is an object with locale (${LOCALE_RULE})`
    );

    expect(policyVersions.listByCampaign(campaignId).map((row) => row.version)).toEqual([1]);
    await expect(fs.readdir(path.join(campaignDir, 'policy'))).resolves.toEqual(['policy.v1.yaml']);
    expect(eventLog.listOwnerAudit('session-1')).toEqual([]);
    expect(published).toEqual([]);

    // A safe locale the pinned module does not list is a valid draft: prompts fall back to the
    // module's default locale.
    await expect(draft('engine.locale', 'x-pirate')).resolves.toMatchObject({
      version: 2,
      engine: { locale: 'x-pirate' }
    });
  });

  it('refuse to activate a version whose file holds an unsafe locale, naming the file and the field, and change nothing', async () => {
    const {
      commandBus,
      campaigns,
      policyVersions,
      eventLog,
      published,
      session,
      campaignId,
      campaignDir
    } = await openPolicyCampaign();
    await commandBus.execute(new DraftPolicyVersionCommand(session, 'engine.locale', 'pl', 'none'));
    published.length = 0;
    const auditBefore = eventLog.listOwnerAudit('session-1');
    // The owner edits the draft's file by hand.
    const draftFile = path.join(campaignDir, 'policy', 'policy.v2.yaml');
    await fs.writeFile(
      draftFile,
      POLICY_V1.replace('version: 1', 'version: 2').replace('locale: en', 'locale: ../outside'),
      'utf8'
    );

    await expect(
      commandBus.execute(new ActivatePolicyVersionCommand(session, 2, 'none'))
    ).rejects.toMatchObject({
      message:
        `Invalid policy file ${draftFile}: engine.locale: must be ${LOCALE_RULE}. Fix the file, ` +
        'then try again.',
      cause: expect.any(z.ZodError)
    });
    expect(campaigns.get(campaignId)).toMatchObject({ activePolicyVersion: 1, locale: 'en' });
    expect(policyVersions.listByCampaign(campaignId)).toEqual([
      expect.objectContaining({ version: 1, status: 'active' }),
      expect.objectContaining({ version: 2, status: 'draft' })
    ]);
    expect(eventLog.listOwnerAudit('session-1')).toEqual(auditBefore);
    expect(published).toEqual([]);
  });

  it('roll a draft back, and publish nothing, when its policy file cannot be written', async () => {
    const { commandBus, policyVersions, policyFiles, eventLog, published, session, campaignId } =
      await openPolicyCampaign();
    vi.spyOn(policyFiles, 'write').mockImplementation(() => {
      throw new Error('disk full');
    });

    await expect(
      commandBus.execute(new DraftPolicyVersionCommand(session, 'tone.npcWarmth', 'warm', 'none'))
    ).rejects.toThrow('disk full');
    expect(policyVersions.listByCampaign(campaignId).map((row) => row.version)).toEqual([1]);
    expect(eventLog.listOwnerAudit('session-1')).toEqual([]);
    expect(published).toEqual([]);
  });

  it('write no draft, and no policy file, when its policy_change entry cannot be recorded', async () => {
    const { commandBus, policyVersions, eventLog, published, session, campaignId, campaignDir } =
      await openPolicyCampaign();
    vi.spyOn(eventLog, 'append').mockImplementation(() => {
      throw new Error('event log unavailable');
    });

    await expect(
      commandBus.execute(new DraftPolicyVersionCommand(session, 'tone.npcWarmth', 'warm', 'none'))
    ).rejects.toThrow('event log unavailable');
    expect(policyVersions.listByCampaign(campaignId).map((row) => row.version)).toEqual([1]);
    await expect(fs.readdir(path.join(campaignDir, 'policy'))).resolves.toEqual(['policy.v1.yaml']);
    expect(published).toEqual([]);
  });

  it('roll an activation back, and publish nothing, when its policy_change entry cannot be recorded', async () => {
    const { commandBus, campaigns, policyVersions, eventLog, published, session, campaignId } =
      await openPolicyCampaign();
    await commandBus.execute(new DraftPolicyVersionCommand(session, 'engine.locale', 'pl', 'none'));
    published.length = 0;
    vi.spyOn(eventLog, 'append').mockImplementation(() => {
      throw new Error('event log unavailable');
    });

    await expect(
      commandBus.execute(new ActivatePolicyVersionCommand(session, 2, 'none'))
    ).rejects.toThrow('event log unavailable');
    expect(campaigns.get(campaignId)).toMatchObject({ activePolicyVersion: 1, locale: 'en' });
    expect(policyVersions.listByCampaign(campaignId)).toEqual([
      expect.objectContaining({ version: 1, status: 'active' }),
      expect.objectContaining({ version: 2, status: 'draft' })
    ]);
    expect(published).toEqual([]);
  });

  it('refuse a draft and a read for a campaign that does not exist', async () => {
    const { commandBus, queryBus } = await openPolicyCampaign();
    const missing: SessionContext = { campaignId: 'missing', system, sessionId: 'session-1' };

    await expect(
      commandBus.execute(new DraftPolicyVersionCommand(missing, 'tone.npcWarmth', 'warm', 'none'))
    ).rejects.toThrow('Missing campaign: missing');
    await expect(queryBus.execute(new GetActivePolicyQuery(missing))).rejects.toThrow(
      'Missing campaign: missing'
    );
  });

  it('refuse to activate a version without its policy file, or without its lifecycle row', async () => {
    const { commandBus, policyVersions, published, session, campaignId, campaignDir } =
      await openPolicyCampaign();

    await expect(
      commandBus.execute(new ActivatePolicyVersionCommand(session, 4, 'none'))
    ).rejects.toThrow(/policy\.v4\.yaml/);

    await fs.writeFile(
      path.join(campaignDir, 'policy', 'policy.v4.yaml'),
      POLICY_V1.replace('version: 1', 'version: 4'),
      'utf8'
    );

    await expect(
      commandBus.execute(new ActivatePolicyVersionCommand(session, 4, 'none'))
    ).rejects.toThrow(`Cannot activate missing policy version 4 for campaign ${campaignId}`);
    expect(policyVersions.listByCampaign(campaignId)).toEqual([
      expect.objectContaining({ version: 1, status: 'active' })
    ]);
    expect(published).toEqual([]);
  });
});

/** The refusal of a change under the kid safety floor that lowers the level. */
function loweredFrom(floor: string, level: string) {
  return (
    `This change would lower the campaign's kid safety level from ${floor} to ${level}, which ` +
    "only the campaign's owner can do, in the terminal app (/policy) or in the campaign's policy " +
    'file.'
  );
}

describe('the policy commands under the kid safety floor', () => {
  it('draft a version that raises or keeps the kid safety level, and refuse one that lowers it, writing nothing', async () => {
    const { commandBus, policyVersions, eventLog, published, session, campaignId, campaignDir } =
      await openPolicyCampaign();
    const draft = (pathExpression: string, rawValue: string) =>
      commandBus.execute(
        new DraftPolicyVersionCommand(session, pathExpression, rawValue, 'kidSafetyFloor')
      );

    await expect(draft('tone.kidSafetyLevel', 'strict')).resolves.toMatchObject({
      version: 2,
      tone: { kidSafetyLevel: 'strict' }
    });
    await commandBus.execute(new ActivatePolicyVersionCommand(session, 2, 'kidSafetyFloor'));
    published.length = 0;
    const auditBefore = eventLog.listOwnerAudit('session-1');

    await expect(draft('tone.kidSafetyLevel', 'cautious')).rejects.toThrow(
      loweredFrom('strict', 'cautious')
    );
    await expect(draft('tone.kidSafetyLevel', 'standard')).rejects.toThrow(
      loweredFrom('strict', 'standard')
    );
    expect(policyVersions.listByCampaign(campaignId).map((row) => row.version)).toEqual([1, 2]);
    await expect(fs.readdir(path.join(campaignDir, 'policy'))).resolves.toEqual([
      'policy.v1.yaml',
      'policy.v2.yaml'
    ]);
    expect(eventLog.listOwnerAudit('session-1')).toEqual(auditBefore);
    expect(published).toEqual([]);

    // A change of another field keeps the level, so the floor lets it through.
    await expect(draft('tone.npcWarmth', 'warm')).resolves.toMatchObject({
      version: 3,
      tone: { npcWarmth: 'warm', kidSafetyLevel: 'strict' }
    });
  });

  it('activate a version that raises the kid safety level, and refuse one that lowers it, changing nothing', async () => {
    const { commandBus, campaigns, policyVersions, eventLog, published, session, campaignId } =
      await openPolicyCampaign();
    await commandBus.execute(
      new DraftPolicyVersionCommand(session, 'tone.kidSafetyLevel', 'strict', 'none')
    );
    await expect(
      commandBus.execute(new ActivatePolicyVersionCommand(session, 2, 'kidSafetyFloor'))
    ).resolves.toMatchObject({ version: 2, tone: { kidSafetyLevel: 'strict' } });
    published.length = 0;
    const auditBefore = eventLog.listOwnerAudit('session-1');

    // Version 1, at standard, is still there to activate again; under the floor it is refused.
    await expect(
      commandBus.execute(new ActivatePolicyVersionCommand(session, 1, 'kidSafetyFloor'))
    ).rejects.toThrow(loweredFrom('strict', 'standard'));
    expect(campaigns.get(campaignId)).toMatchObject({ activePolicyVersion: 2 });
    expect(policyVersions.listByCampaign(campaignId)).toEqual([
      expect.objectContaining({ version: 1, status: 'superseded' }),
      expect.objectContaining({ version: 2, status: 'active' })
    ]);
    expect(eventLog.listOwnerAudit('session-1')).toEqual(auditBefore);
    expect(published).toEqual([]);

    // Activating the active version again keeps the level.
    await expect(
      commandBus.execute(new ActivatePolicyVersionCommand(session, 2, 'kidSafetyFloor'))
    ).resolves.toMatchObject({ version: 2 });
  });

  it('without the guard, draft and activate a version that lowers the kid safety level, as the owner does', async () => {
    const { commandBus, campaigns, session, campaignId } = await openPolicyCampaign();
    await commandBus.execute(
      new DraftPolicyVersionCommand(session, 'tone.kidSafetyLevel', 'strict', 'none')
    );
    await commandBus.execute(new ActivatePolicyVersionCommand(session, 2, 'none'));

    await expect(
      commandBus.execute(
        new DraftPolicyVersionCommand(session, 'tone.kidSafetyLevel', 'standard', 'none')
      )
    ).resolves.toMatchObject({ version: 3, tone: { kidSafetyLevel: 'standard' } });
    await expect(
      commandBus.execute(new ActivatePolicyVersionCommand(session, 3, 'none'))
    ).resolves.toMatchObject({ version: 3, tone: { kidSafetyLevel: 'standard' } });
    await expect(
      commandBus.execute(new ActivatePolicyVersionCommand(session, 1, 'none'))
    ).resolves.toMatchObject({ version: 1, tone: { kidSafetyLevel: 'standard' } });
    expect(campaigns.get(campaignId)).toMatchObject({ activePolicyVersion: 1 });
  });
});
