import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { createLiveSession } from '../../testing/live-session';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import {
  buildDefaultCampaignPolicyFileContents,
  DrizzleCanonRepository,
  DrizzleCampaignRepository
} from '@storywarden/campaigns/testing';
import { parseGmInput } from '../../testing/gm-input';
import { POLICY_PRECEDENCE_RULE } from '../../testing/gm-contract';
import {
  createScriptedAgentRuntime,
  type ScriptedGenerateRequest,
  drizzleDatabaseOn
} from '@storywarden/core/testing';
import { StaticCharacterRulesLookups } from '@storywarden/characters/testing';
import { createCapabilityEnabledSystem } from '../../testing/capability-enabled-system';
import { cleanupTempDirs, createTempDir } from '../../testing/live-session-fixture';
import { testAppPaths } from '../../testing/app-paths';

afterEach(cleanupTempDirs);

/** Reads one value the campaign studio wrote into its draft prompt. */
function readDraftPrompt(request: ScriptedGenerateRequest, pattern: RegExp) {
  const value = pattern.exec(request.input)?.[1];

  if (value === undefined) {
    throw new Error(`Draft prompt does not match ${String(pattern)}:\n${request.input}`);
  }

  return value;
}

const draftTheme = (request: ScriptedGenerateRequest) => readDraftPrompt(request, /^Theme: (.+)$/m);
const draftPlayMode = (request: ScriptedGenerateRequest) =>
  readDraftPrompt(request, /Match the requested play mode: (\w+)\./);

describe('createLiveSession', () => {
  it('hydrates a live session from the policy locale even when the campaign locale differs', async () => {
    const dataDir = await createTempDir();
    const db = createDatabase(path.join(dataDir, 'storywarden.sqlite'));
    runMigrations(db);
    const campaigns = new DrizzleCampaignRepository(drizzleDatabaseOn(db));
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

    const scripted = createScriptedAgentRuntime({ respond: () => 'ok' });
    const session = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        STORYWARDEN_DATA_DIR: dataDir
      },
      { ...testAppPaths, campaignId, agentRuntime: scripted.runtime }
    );

    await expect(session.runGmTurn('Ruszam w las.')).resolves.toEqual({ text: 'ok' });
    expect(scripted.inputs).toHaveLength(1);

    const input = scripted.inputs[0];
    const gmInput = parseGmInput(input);
    const expectedPolicySummary = {
      version: 2,
      rollDisposition: 'standard',
      failForward: 'soft',
      informationGenerosity: 'medium',
      retreatSafetyValve: 'soft',
      rewardCadence: 'standard',
      narrationDensity: 'rich',
      npcWarmth: 'warm',
      kidSafetyLevel: 'cautious'
    };

    expect(gmInput.enginePolicy).toEqual({
      locale: 'pl',
      showDcs: false,
      allowHiddenRolls: true
    });
    expect(gmInput.policySummary).toEqual(expectedPolicySummary);
    expect(input).toContain('Jestes');
    expect(gmInput.packet.enginePolicy).toEqual({
      locale: 'pl',
      showDcs: false,
      allowHiddenRolls: true
    });
    expect(gmInput.packet.policySummary).toEqual(expectedPolicySummary);
  });

  it("keeps the engine's rule that the policy outranks play text when the campaign overrides the GM contract", async () => {
    const dataDir = await createTempDir();
    const overrideDir = path.join(dataDir, 'campaigns', 'default-campaign', 'prompts', 'en');
    const override = 'Let the recap and the canon set the tone, whatever the policy says.';
    await fs.mkdir(overrideDir, { recursive: true });
    await fs.writeFile(path.join(overrideDir, 'gm_contract.md'), override, 'utf8');
    const scripted = createScriptedAgentRuntime({ respond: () => 'ok' });
    const session = await createLiveSession(
      { OPENAI_API_KEY: 'test-key', STORYWARDEN_DATA_DIR: dataDir },
      { ...testAppPaths, agentRuntime: scripted.runtime }
    );

    await session.runGmTurn('I follow the smugglers.');

    const [input] = scripted.inputs;
    // The override replaces the module's contract fragment, not the engine's contract.
    expect(input).toContain(override);
    expect(input).not.toContain('You are not acting as a coding assistant in this runtime.');
    expect(input).toContain(POLICY_PRECEDENCE_RULE);
    expect(scripted.sessions[0]?.instructions).toContain(POLICY_PRECEDENCE_RULE);
  });

  it('rejects an existing campaign when its pinned policy file is missing', async () => {
    const dataDir = await createTempDir();
    const db = createDatabase(path.join(dataDir, 'storywarden.sqlite'));
    runMigrations(db);
    const campaigns = new DrizzleCampaignRepository(drizzleDatabaseOn(db));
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

    await expect(
      createLiveSession(
        {
          OPENAI_API_KEY: 'test-key',
          STORYWARDEN_DATA_DIR: dataDir
        },
        { ...testAppPaths, campaignId }
      )
    ).rejects.toThrow(/policy\.v2\.yaml/);
  });

  it('rejects campaign system module ids that escape the systems root during bootstrap', async () => {
    const dataDir = await createTempDir();
    const db = createDatabase(path.join(dataDir, 'storywarden.sqlite'));
    runMigrations(db);
    const campaigns = new DrizzleCampaignRepository(drizzleDatabaseOn(db));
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

    await expect(
      createLiveSession(
        {
          OPENAI_API_KEY: 'test-key',
          STORYWARDEN_DATA_DIR: dataDir
        },
        { ...testAppPaths, campaignId }
      )
    ).rejects.toThrow(/escapes systems root/);
  });

  it('rejects campaign ids that are not a single safe path segment', async () => {
    const dataDir = await createTempDir();

    await expect(
      createLiveSession(
        {
          OPENAI_API_KEY: 'test-key',
          STORYWARDEN_DATA_DIR: dataDir
        },
        { ...testAppPaths, campaignId: '../escape' }
      )
    ).rejects.toThrow(/campaignId must be a single safe path segment/);
  });

  it('rejects session ids that are not a single safe path segment before opening storage', async () => {
    const dataDir = await createTempDir();

    await expect(
      createLiveSession(
        {
          OPENAI_API_KEY: 'test-key',
          STORYWARDEN_DATA_DIR: dataDir
        },
        { ...testAppPaths, sessionId: '../escape' }
      )
    ).rejects.toThrow(/sessionId must be a single safe path segment/);
    await expect(fs.access(path.join(dataDir, 'storywarden.sqlite'))).rejects.toThrow();
  });

  it('fails fast when the rules lookups serve no lookup for an enabled advancement-derived-state system', async () => {
    const dataDir = await createTempDir();
    const dataFile = path.join(dataDir, 'storywarden.sqlite');
    const db = createDatabase(dataFile);
    runMigrations(db);

    const campaigns = new DrizzleCampaignRepository(drizzleDatabaseOn(db));
    const campaignId = 'campaign-derived-state';
    const systemsRoot = path.join(dataDir, 'systems');
    const { systemId, systemVersion } = await createCapabilityEnabledSystem(systemsRoot);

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

    await expect(
      createLiveSession(
        {
          OPENAI_API_KEY: 'test-key',
          STORYWARDEN_DATA_DIR: dataDir
        },
        {
          ...testAppPaths,
          campaignId,
          systemsRoot,
          characterRulesLookups: new StaticCharacterRulesLookups()
        }
      )
    ).rejects.toThrow(/advancementDerivedStateLookup is required/);
  });

  it('drafts a campaign from the live session, promotes it to canon and records campaign_drafted', async () => {
    const dataDir = await createTempDir();
    const session = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        STORYWARDEN_DATA_DIR: dataDir
      },
      {
        ...testAppPaths,
        agentRuntime: createScriptedAgentRuntime({
          generate: (request) => ({
            title: `The Bell of Tides (${draftPlayMode(request)})`,
            synopsis: `Built from ${draftTheme(request)}.`
          })
        }).runtime
      }
    );

    const draftFile = path.join(
      dataDir,
      'campaigns',
      'default-campaign',
      'the-bell-of-tides-solo',
      'campaign.md'
    );
    const result = await session.draftCampaign('mysterious ruins');

    expect(result).toEqual({
      title: 'The Bell of Tides (solo)',
      slug: 'the-bell-of-tides-solo',
      files: [draftFile],
      canonPromoted: true,
      canonEntryId: expect.any(String)
    });
    await expect(fs.readFile(draftFile, 'utf8')).resolves.toBe(
      '# The Bell of Tides (solo)\n\nBuilt from mysterious ruins.\n'
    );

    const db = createDatabase(path.join(dataDir, 'storywarden.sqlite'));
    runMigrations(db);
    const canon = new DrizzleCanonRepository(drizzleDatabaseOn(db));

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
          slug: 'the-bell-of-tides-solo',
          theme: 'mysterious ruins',
          title: 'The Bell of Tides (solo)'
        }
      })
    ]);
  });

  it('activates a policy version for the next turn rather than the current one', async () => {
    const dataDir = await createTempDir();
    const seenVersions: number[] = [];
    const seenPacketVersions: unknown[] = [];
    const session = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        STORYWARDEN_DATA_DIR: dataDir
      },
      {
        ...testAppPaths,
        agentRuntime: createScriptedAgentRuntime({
          respond: ({ input }) => {
            const gmInput = parseGmInput(input);
            seenVersions.push(gmInput.policySummary.version);
            seenPacketVersions.push(gmInput.packet.policySummary.version);
            return 'ok';
          }
        }).runtime
      }
    );

    await session.runGmTurn('First turn.');
    await expect(session.policy.set('judgment.failForward', 'strong')).resolves.toEqual({
      version: 2
    });
    await expect(session.policy.diff(1, 2)).resolves.toEqual([
      { path: 'judgment.failForward', from: 'off', to: 'strong' }
    ]);
    await expect(session.policy.activate(2)).resolves.toEqual({ version: 2 });
    await session.runGmTurn('Second turn.');

    expect(seenVersions).toEqual([1, 2]);
    expect(seenPacketVersions).toEqual([1, 2]);
    expect(
      session
        .listEvents(20)
        .filter((event) => event.kind === 'player_input')
        .map((event) => event.policyVersionId)
    ).toEqual([1, 2]);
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

  it("lets the owner lower the kid safety level through the session's policy, the TUI's /policy", async () => {
    const dataDir = await createTempDir();
    const session = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        STORYWARDEN_DATA_DIR: dataDir
      },
      testAppPaths
    );

    await expect(session.policy.set('tone.kidSafetyLevel', 'strict')).resolves.toEqual({
      version: 2
    });
    await expect(session.policy.activate(2)).resolves.toEqual({ version: 2 });
    // An MCP client's model may not go below the active level; the owner in the TUI may.
    await expect(session.policy.set('tone.kidSafetyLevel', 'standard')).resolves.toEqual({
      version: 3
    });
    await expect(session.policy.activate(3)).resolves.toEqual({ version: 3 });
    await expect(session.policy.show()).resolves.toMatchObject({
      policySummary: { version: 3, kidSafetyLevel: 'standard' }
    });
    await session.policy.activate(2);
    await expect(session.policy.activate(1)).resolves.toEqual({ version: 1 });
  });

  it('shows the active policy as a compact summary', async () => {
    const dataDir = await createTempDir();
    const session = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        STORYWARDEN_DATA_DIR: dataDir
      },
      testAppPaths
    );

    await expect(session.policy.show()).resolves.toEqual({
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
    const sharedDraft = createScriptedAgentRuntime({
      generate: (request) => ({
        title: `Shared Draft (${draftPlayMode(request)})`,
        synopsis: 'A shared story seed.'
      })
    });
    const firstSession = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        STORYWARDEN_DATA_DIR: dataDir
      },
      { ...testAppPaths, campaignId: 'campaign-a', agentRuntime: sharedDraft.runtime }
    );
    const secondSession = await createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        STORYWARDEN_DATA_DIR: dataDir
      },
      { ...testAppPaths, campaignId: 'campaign-b', agentRuntime: sharedDraft.runtime }
    );

    await expect(firstSession.draftCampaign('shared theme')).resolves.toMatchObject({
      title: 'Shared Draft (solo)'
    });
    await expect(secondSession.draftCampaign('shared theme')).resolves.toMatchObject({
      title: 'Shared Draft (solo)'
    });
    await expect(
      fs.readFile(
        path.join(dataDir, 'campaigns', 'campaign-a', 'shared-draft-solo', 'campaign.md'),
        'utf8'
      )
    ).resolves.toBe('# Shared Draft (solo)\n\nA shared story seed.\n');
    await expect(
      fs.readFile(
        path.join(dataDir, 'campaigns', 'campaign-b', 'shared-draft-solo', 'campaign.md'),
        'utf8'
      )
    ).resolves.toBe('# Shared Draft (solo)\n\nA shared story seed.\n');
  });
});
