import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import { z } from 'zod';
import { expect } from '@storywarden/shared/testing';
import { buildDefaultCampaignPolicyFileContents } from '@storywarden/campaigns/testing';
import { StaticCharacterRulesLookups } from '@storywarden/characters/testing';
import { createScriptedAgentRuntime } from '@storywarden/core/testing';
import { parseGmInput } from '../../testing/gm-input';
import { testAppPaths } from '../../testing/app-paths';
import { REPO_SYSTEMS_ROOT } from '@storywarden/game-systems/testing';
import { openPlayStorage, type PlayStorage } from '../../testing/play-storage';
import {
  openStorywarden,
  type DisposableStorywarden,
  type OpenStorywardenOptions
} from '../../testing/storywarden';
import type { AppPaths } from '../api/app-paths.types';
import type {
  CampaignOnboarding,
  ResumeOutcome,
  SessionOpened,
  Storywarden
} from '../api/handles.types';
import type { UseCaseResult } from '../api/results.types';

const tempDirs: string[] = [];
const openFacades: DisposableStorywarden[] = [];
const openStorages: PlayStorage[] = [];

const SHRINE_SCENE = {
  locationId: 'shrine-threshold',
  title: 'Shrine Threshold',
  summary: 'The party waits at the cracked shrine doors.',
  activeNpcIds: [],
  openThreads: ['enter the lower shrine'],
  round: 0
};

async function createTempDir() {
  const dir = await fsPromises.mkdtemp(path.join(os.tmpdir(), 'storywarden-service-'));
  tempDirs.push(dir);
  return dir;
}

/** The facade on the repository's systems, with the test's injections. */
async function open(dataDir: string, injected?: Omit<OpenStorywardenOptions, keyof AppPaths>) {
  const facade = await openStorywarden(
    { OPENAI_API_KEY: 'test-key', STORYWARDEN_DATA_DIR: dataDir },
    { ...testAppPaths, ...injected }
  );
  openFacades.push(facade);
  return facade;
}

/** A second connection to the same database, to seed rows and check what the facade wrote. */
function inspect(dataDir: string) {
  const storage = openPlayStorage(path.join(dataDir, 'storywarden.sqlite'));
  openStorages.push(storage);
  return storage;
}

function unwrap<T, E extends { kind: string }>(result: UseCaseResult<T, E>): T {
  if (!result.ok) {
    throw new Error(`Expected ok, got ${result.error.kind}`);
  }

  return result.value;
}

function expectSession(outcome: ResumeOutcome): SessionOpened {
  if (outcome.kind !== 'session') {
    throw new Error(`Expected a session, got ${outcome.kind}`);
  }

  return { session: outcome.session, opening: outcome.opening };
}

function expectOnboarding(outcome: ResumeOutcome): CampaignOnboarding {
  if (outcome.kind !== 'onboarding') {
    throw new Error(`Expected onboarding, got ${outcome.kind}`);
  }

  return outcome.onboarding;
}

async function createExampleCampaign(facade: Storywarden, name = 'Ashfall') {
  return unwrap(
    await facade.createCampaign({
      systemId: 'example-fantasy',
      systemVersion: '0.2.0',
      name,
      playMode: 'solo'
    })
  );
}

function countEvents(storage: PlayStorage) {
  const row = storage.db.prepare('SELECT COUNT(*) AS count FROM event_log').get() as {
    count: number;
  };

  return row.count;
}

function sessionStatuses(storage: PlayStorage, campaignId: string) {
  return storage.campaign.sessions.listByCampaign(campaignId).map((session) => session.status);
}

/** A runtime that answers every GM run with the same text. */
function replyingRuntime(reply: string) {
  return createScriptedAgentRuntime({ respond: () => reply }).runtime;
}

/** A runtime for tests that never reach the model: any run or generate fails. */
function unusedRuntime() {
  return createScriptedAgentRuntime().runtime;
}

const sceneTitleSchema = z.looseObject({ title: z.string() });

afterEach(async () => {
  await Promise.all(openFacades.splice(0).map((facade) => facade.dispose()));

  for (const storage of openStorages.splice(0)) {
    storage.db.close();
  }

  await Promise.all(
    tempDirs.splice(0).map((dir) => fsPromises.rm(dir, { recursive: true, force: true }))
  );
});

describe('StorywardenService', () => {
  it('lists installed systems as summaries', async () => {
    const facade = await open(await createTempDir());
    const systems = await facade.listSystems();

    expect(systems).toContainEqual({
      id: 'example-fantasy',
      version: '0.2.0',
      displayName: 'Example Fantasy',
      defaultLocale: 'en',
      supportedLocales: ['en', 'pl']
    });
    expect(systems.map((system) => `${system.id}@${system.version}`)).toContain(
      'srd5e-basic@1.0.0'
    );
  });

  it('lists and creates campaigns on the playable systems when a module folder escapes the systems root', async () => {
    const systemsRoot = await createTempDir();
    const outside = await createTempDir();
    const exampleFantasy = path.join('example-fantasy', '0.2.0');

    fs.cpSync(
      path.join(REPO_SYSTEMS_ROOT, exampleFantasy),
      path.join(systemsRoot, exampleFantasy),
      {
        recursive: true
      }
    );
    // `linked/1.0.0/` resolves outside the systems root, so no campaign can be pinned to it.
    fs.cpSync(path.join(REPO_SYSTEMS_ROOT, exampleFantasy), path.join(outside, 'linked', '1.0.0'), {
      recursive: true
    });
    fs.symlinkSync(path.join(outside, 'linked'), path.join(systemsRoot, 'linked'), 'dir');

    const facade = await openStorywarden(
      { OPENAI_API_KEY: 'test-key', STORYWARDEN_DATA_DIR: await createTempDir() },
      { ...testAppPaths, systemsRoot }
    );
    openFacades.push(facade);

    expect((await facade.listSystems()).map((system) => `${system.id}@${system.version}`)).toEqual([
      'example-fantasy@0.2.0'
    ]);
    expect(
      (
        await facade.createCampaign({
          systemId: 'example-fantasy',
          systemVersion: '0.2.0',
          name: 'Ashfall',
          playMode: 'solo'
        })
      ).ok
    ).toBe(true);
  });

  it('lists campaigns with their latest session or null', async () => {
    const dataDir = await createTempDir();
    const storage = inspect(dataDir);
    const { campaigns, sessions } = storage.campaign;
    const played = campaigns.create({
      name: 'Ashfall',
      playMode: 'kids',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0',
      activePolicyVersion: 1
    });
    const fresh = campaigns.create({
      name: 'Empty Road',
      playMode: 'solo',
      systemModuleId: 'srd5e-basic',
      systemModuleVersion: '1.0.0',
      activePolicyVersion: 1
    });
    sessions.close(sessions.create({ campaignId: played, title: 'Session 6' }));
    sessions.create({ campaignId: played, title: 'Session 7' });

    const facade = await open(dataDir);
    const listed = await facade.listCampaigns();

    expect(listed).toHaveLength(2);
    expect(listed).toEqual(
      expect.arrayContaining([
        {
          id: played,
          name: 'Ashfall',
          systemModuleId: 'example-fantasy',
          systemModuleVersion: '0.2.0',
          playMode: 'kids',
          latestSession: { title: 'Session 7', status: 'open' }
        },
        {
          id: fresh,
          name: 'Empty Road',
          systemModuleId: 'srd5e-basic',
          systemModuleVersion: '1.0.0',
          playMode: 'solo',
          latestSession: null
        }
      ])
    );
  });

  it('returns system_not_installed and empty_campaign_name from createCampaign', async () => {
    const facade = await open(await createTempDir());

    await expect(
      facade.createCampaign({
        systemId: 'missing-system',
        systemVersion: '9.9.9',
        name: 'Ashfall',
        playMode: 'solo'
      })
    ).resolves.toEqual({
      ok: false,
      error: { kind: 'system_not_installed', systemId: 'missing-system', systemVersion: '9.9.9' }
    });
    await expect(
      facade.createCampaign({
        systemId: 'example-fantasy',
        systemVersion: '0.2.0',
        name: '   ',
        playMode: 'solo'
      })
    ).resolves.toEqual({ ok: false, error: { kind: 'empty_campaign_name' } });
    await expect(facade.listCampaigns()).resolves.toEqual([]);
  });

  it('creates a campaign with its policy file and returns an onboarding handle', async () => {
    const dataDir = await createTempDir();
    const facade = await open(dataDir);
    const onboarding = unwrap(
      await facade.createCampaign({
        systemId: 'example-fantasy',
        systemVersion: '0.2.0',
        name: '  Misty Vale  ',
        playMode: 'kids'
      })
    );
    const campaignId = onboarding.campaign.id;

    expect(onboarding.campaign).toEqual({
      id: expect.any(String),
      name: 'Misty Vale',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0',
      playMode: 'kids'
    });
    expect(
      fs.existsSync(path.join(dataDir, 'campaigns', campaignId, 'policy', 'policy.v1.yaml'))
    ).toBe(true);
    expect(await onboarding.characters.list()).toEqual([]);
    expect(await onboarding.characters.hasPlayableCharacter()).toBe(false);
    expect(onboarding.characters.activeDraft()).toBeNull();
    await expect(facade.listCampaigns()).resolves.toEqual([
      { ...onboarding.campaign, latestSession: null }
    ]);
  });

  it('rolls the campaign back when its policy file cannot be written, so a retry creates it once', async () => {
    const dataDir = await createTempDir();
    const facade = await open(dataDir);
    const blocker = path.join(dataDir, 'campaigns');

    // A file where the campaigns folder belongs makes the policy file unwritable.
    fs.writeFileSync(blocker, 'not a folder');

    await expect(createExampleCampaign(facade)).rejects.toThrow();
    await expect(facade.listCampaigns()).resolves.toEqual([]);

    fs.rmSync(blocker);
    const onboarding = await createExampleCampaign(facade);

    await expect(facade.listCampaigns()).resolves.toEqual([
      { ...onboarding.campaign, latestSession: null }
    ]);
  });

  it('refuses startSession without a playable character', async () => {
    const dataDir = await createTempDir();
    const facade = await open(dataDir, { agentRuntime: unusedRuntime() });
    const onboarding = await createExampleCampaign(facade);

    await expect(onboarding.startSession()).resolves.toEqual({
      ok: false,
      error: { kind: 'no_playable_character', campaignId: onboarding.campaign.id }
    });
    expect(sessionStatuses(inspect(dataDir), onboarding.campaign.id)).toEqual([]);
  });

  it('uses an injected agent runtime for the session opening', async () => {
    const dataDir = await createTempDir();
    const scripted = createScriptedAgentRuntime();
    scripted.queueRuns({
      inputIncludes: ['Lifecycle kind: session_opening'],
      reply: 'Injected opening.'
    });
    const facade = await open(dataDir, { agentRuntime: scripted.runtime });
    const onboarding = await createExampleCampaign(facade);

    await onboarding.characters.importTemplate('apprentice-scout');

    const { opening } = unwrap(await onboarding.startSession());

    expect(opening).toEqual({ text: 'Injected opening.' });
    expect(scripted.sessions).toHaveLength(1);
    expect(scripted.remainingRuns()).toBe(0);
  });

  it('starts the first session after a template import during onboarding', async () => {
    const dataDir = await createTempDir();
    const storage = inspect(dataDir);
    const facade = await open(dataDir, {
      agentRuntime: replyingRuntime('GM opening: Briarbridge waits.')
    });
    const onboarding = unwrap(
      await facade.createCampaign({
        systemId: 'srd5e-basic',
        systemVersion: '1.0.0',
        name: 'Briarbridge',
        playMode: 'solo'
      })
    );

    const { characterId } = await onboarding.characters.importTemplate('ironvale-fighter');

    expect(await onboarding.characters.hasPlayableCharacter()).toBe(true);
    expect(countEvents(storage)).toBe(0);

    const { session, opening } = unwrap(await onboarding.startSession());

    expect(opening).toEqual({ text: 'GM opening: Briarbridge waits.' });
    expect(session.campaign).toEqual(onboarding.campaign);
    expect(session.session).toEqual({ id: expect.any(String), title: 'Session 1' });
    expect(await session.characters.list()).toEqual([
      expect.objectContaining({
        id: characterId,
        displayName: 'Rowan Ironvale',
        summary: expect.arrayContaining(['Fighter'])
      })
    ]);
    expect(sessionStatuses(storage, onboarding.campaign.id)).toEqual(['open']);
    expect(
      storage.eventLog.listRecent(session.session.id, 100).map((event) => event.kind)
    ).not.toContain('character_imported');
    expect(
      storage.eventLog.listRecent(session.session.id, 100).map((event) => event.kind)
    ).toContain('session_opening_completed');
  });

  it('starts the first session after a character draft completes during onboarding', async () => {
    const dataDir = await createTempDir();
    const storage = inspect(dataDir);
    const facade = await open(dataDir, {
      agentRuntime: replyingRuntime('GM opening: The campfire gutters in the rain.'),
      generateCharacterSuggestion: () =>
        Promise.resolve({
          narrative: { origin: 'Road warden' },
          stepPrompt: 'Scout or Hedge Mage?',
          suggestedStepId: 'archetype'
        })
    });
    const onboarding = await createExampleCampaign(facade, 'Misty Vale');
    const campaignId = onboarding.campaign.id;
    const { characters } = onboarding;

    const started = await characters.startDraft('sharp-eyed traveler');

    expect(started).toEqual({
      draftId: expect.any(String),
      currentStepId: 'archetype',
      nextPrompt: 'Scout or Hedge Mage?',
      options: [
        { id: 'scout', label: 'Scout' },
        { id: 'hedge-mage', label: 'Hedge Mage' }
      ]
    });
    expect(characters.activeDraft()).toEqual(started);

    const continued = unwrap(await characters.choose('scout'));

    expect(continued).toEqual({
      status: 'continued',
      draft: {
        draftId: started.draftId,
        currentStepId: 'origin',
        nextPrompt: expect.stringContaining('learned their craft'),
        options: []
      }
    });
    expect(await characters.hasPlayableCharacter()).toBe(false);
    await expect(onboarding.startSession()).resolves.toEqual({
      ok: false,
      error: { kind: 'no_playable_character', campaignId }
    });

    const completed = unwrap(await characters.choose('Moss-road caravan child'));

    if (completed.status !== 'completed') {
      throw new Error('Expected the draft to complete');
    }

    expect(characters.activeDraft()).toBeNull();
    expect(await characters.hasPlayableCharacter()).toBe(true);
    expect(storage.characters.characters.listSummaries(campaignId)).toEqual([
      expect.objectContaining({ id: completed.characterId })
    ]);
    expect(countEvents(storage)).toBe(0);
    expect(sessionStatuses(storage, campaignId)).toEqual([]);

    const { session, opening } = unwrap(await onboarding.startSession());

    expect(opening).toEqual({ text: 'GM opening: The campfire gutters in the rain.' });
    expect(session.session).toEqual({ id: expect.any(String), title: 'Session 1' });
    expect(await session.characters.list()).toEqual([
      expect.objectContaining({ id: completed.characterId })
    ]);
    expect(sessionStatuses(storage, campaignId)).toEqual(['open']);
  });

  it('returns campaign_not_found for an unknown id', async () => {
    const facade = await open(await createTempDir());

    await expect(facade.resumeCampaign('missing-campaign')).resolves.toEqual({
      ok: false,
      error: { kind: 'campaign_not_found', campaignId: 'missing-campaign' }
    });
  });

  it('fails to resume a campaign pinned to a system that is not installed', async () => {
    const dataDir = await createTempDir();
    const campaignId = inspect(dataDir).campaign.campaigns.create({
      name: 'Lost Pin',
      playMode: 'solo',
      systemModuleId: 'missing-system',
      systemModuleVersion: '9.9.9',
      activePolicyVersion: 1
    });

    await expect((await open(dataDir)).resumeCampaign(campaignId)).rejects.toThrow(
      'Installed system not found: missing-system@9.9.9'
    );
  });

  it('fails with the same error when the rules lookups are replaced', async () => {
    const dataDir = await createTempDir();
    const campaignId = inspect(dataDir).campaign.campaigns.create({
      name: 'Lost Pin',
      playMode: 'solo',
      systemModuleId: 'missing-system',
      systemModuleVersion: '9.9.9',
      activePolicyVersion: 1
    });
    // Replaced rules lookups never load the pinned module; the installed check still runs.
    const facade = await open(dataDir, {
      characterRulesLookups: new StaticCharacterRulesLookups()
    });

    await expect(facade.resumeCampaign(campaignId)).rejects.toThrow(
      'Installed system not found: missing-system@9.9.9'
    );
  });

  it('resumes into onboarding when the campaign has no playable character', async () => {
    const dataDir = await createTempDir();
    const storage = inspect(dataDir);
    const campaignId = storage.campaign.campaigns.create({
      name: 'Empty Road',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0',
      activePolicyVersion: 1
    });
    await fsPromises.mkdir(path.join(dataDir, 'campaigns', campaignId, 'policy'), {
      recursive: true
    });
    await fsPromises.writeFile(
      path.join(dataDir, 'campaigns', campaignId, 'policy', 'policy.v1.yaml'),
      buildDefaultCampaignPolicyFileContents({ locale: 'en', version: 1 }),
      'utf8'
    );
    const facade = await open(dataDir, { agentRuntime: replyingRuntime('GM opening: The road.') });

    const onboarding = expectOnboarding(unwrap(await facade.resumeCampaign(campaignId)));

    expect(onboarding.campaign).toEqual({
      id: campaignId,
      name: 'Empty Road',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0',
      playMode: 'solo'
    });
    expect(await onboarding.characters.hasPlayableCharacter()).toBe(false);
    expect(sessionStatuses(storage, campaignId)).toEqual([]);

    await onboarding.characters.importTemplate('apprentice-scout');

    await expect(onboarding.startSession()).resolves.toEqual({
      ok: true,
      value: expect.objectContaining({ opening: { text: 'GM opening: The road.' } })
    });
    expect(sessionStatuses(storage, campaignId)).toEqual(['open']);
  });

  it('reuses the open session and opens Session N+1 with the carried-over recap and scene', async () => {
    const dataDir = await createTempDir();
    const storage = inspect(dataDir);
    const scripted = createScriptedAgentRuntime({
      respond: ({ input }) => {
        const gm = parseGmInput(input);

        return gm.lifecycleKind === 'session_wrap_up'
          ? 'Wrap-up: The party pauses at the shrine threshold.'
          : [
              `Opening: ${String(gm.openingKind)}`,
              `scene=${sceneTitleSchema.parse(gm.packet.scene).title}`,
              `recap=${gm.packet.recap}`,
              `play=${gm.playMode}`
            ].join(' | ');
      }
    });
    scripted.queueOutputs({ title: 'Storm Frontier', synopsis: 'Built from storm frontier.' });
    const facade = await open(dataDir, { agentRuntime: scripted.runtime });
    const onboarding = unwrap(
      await facade.createCampaign({
        systemId: 'example-fantasy',
        systemVersion: '0.2.0',
        name: 'Ashfall',
        playMode: 'mixed'
      })
    );
    const campaignId = onboarding.campaign.id;

    await onboarding.characters.importTemplate('apprentice-scout');
    const first = unwrap(await onboarding.startSession());

    expect(first.session.session.title).toBe('Session 1');

    const reused = expectSession(unwrap(await facade.resumeCampaign(campaignId)));

    expect(reused.session.session).toEqual(first.session.session);
    expect(reused.opening.text).toContain('Opening: resume');
    expect(sessionStatuses(storage, campaignId)).toEqual(['open']);

    storage.campaign.sessions.setSceneState(first.session.session.id, SHRINE_SCENE);
    storage.campaign.sessions.updateRecap(
      first.session.session.id,
      'The shrine doors cracked open.'
    );
    await expect(reused.session.end()).resolves.toEqual({
      kind: 'wrapped_up',
      wrapUp: { text: 'Wrap-up: The party pauses at the shrine threshold.' }
    });

    const next = expectSession(unwrap(await facade.resumeCampaign(campaignId)));

    expect(next.session.session).toEqual({ id: expect.any(String), title: 'Session 2' });
    expect(next.session.session.id).not.toBe(first.session.session.id);
    expect(next.opening).toEqual({
      text: 'Opening: new_session | scene=Shrine Threshold | recap=The shrine doors cracked open. | play=mixed'
    });
    expect(sessionStatuses(storage, campaignId)).toEqual(['open', 'closed']);
    expect(storage.campaign.sessions.get(next.session.session.id)?.recap).toBe(
      'The shrine doors cracked open.'
    );
    expect(storage.campaign.sessions.getSceneState(next.session.session.id)).toEqual(SHRINE_SCENE);
    expect(next.session.campaign.playMode).toBe('mixed');

    await next.session.draftCampaign('storm frontier');

    expect(scripted.generateRequests.map((request) => request.input)).toEqual([
      expect.stringContaining('Match the requested play mode: mixed.')
    ]);
  });

  it('keeps the session it started open when the opening fails, and a retry opens that session as new', async () => {
    const dataDir = await createTempDir();
    const storage = inspect(dataDir);
    let openingFails = true;
    const facade = await open(dataDir, {
      agentRuntime: createScriptedAgentRuntime({
        respond: ({ input }) =>
          openingFails
            ? Promise.reject(new Error('opening failed'))
            : `Opening: ${String(parseGmInput(input).openingKind)}`
      }).runtime
    });
    const onboarding = await createExampleCampaign(facade);
    const campaignId = onboarding.campaign.id;

    await onboarding.characters.importTemplate('apprentice-scout');

    await expect(onboarding.startSession()).rejects.toThrow('opening failed');
    expect(sessionStatuses(storage, campaignId)).toEqual(['open']);

    await expect(facade.resumeCampaign(campaignId)).rejects.toThrow('opening failed');
    expect(sessionStatuses(storage, campaignId)).toEqual(['open']);

    openingFails = false;

    // The player never saw the session open, so the retry narrates a new session's opening.
    const retried = expectSession(unwrap(await facade.resumeCampaign(campaignId)));

    expect(retried.session.session.title).toBe('Session 1');
    expect(retried.opening).toEqual({ text: 'Opening: new_session' });
    expect(sessionStatuses(storage, campaignId)).toEqual(['open']);

    // Once an opening completed, the session resumes.
    const resumed = expectSession(unwrap(await facade.resumeCampaign(campaignId)));

    expect(resumed.session.session).toEqual(retried.session.session);
    expect(resumed.opening).toEqual({ text: 'Opening: resume' });
  });

  it('keeps the session it started open when the session setup fails, and a retry reuses it', async () => {
    const dataDir = await createTempDir();
    const storage = inspect(dataDir);
    const facade = await open(dataDir, { agentRuntime: unusedRuntime() });
    const onboarding = await createExampleCampaign(facade);
    const campaignId = onboarding.campaign.id;

    await onboarding.characters.importTemplate('apprentice-scout');
    // A campaign whose pinned policy file is missing cannot set up a live session.
    await fsPromises.rm(path.join(dataDir, 'campaigns', campaignId, 'policy', 'policy.v1.yaml'));

    await expect(onboarding.startSession()).rejects.toThrow('policy.v1.yaml');
    expect(sessionStatuses(storage, campaignId)).toEqual(['open']);

    await expect(facade.resumeCampaign(campaignId)).rejects.toThrow('policy.v1.yaml');
    expect(
      storage.campaign.sessions
        .listByCampaign(campaignId)
        .map((row) => `${row.title}: ${row.status}`)
    ).toEqual(['Session 1: open']);
  });

  it('ends a session that keeps failing to open without a wrap-up, and the next resume opens the next session', async () => {
    const dataDir = await createTempDir();
    const storage = inspect(dataDir);
    const facade = await open(dataDir, { agentRuntime: replyingRuntime('Opening.') });
    const onboarding = await createExampleCampaign(facade);
    const campaignId = onboarding.campaign.id;
    const policyFile = path.join(dataDir, 'campaigns', campaignId, 'policy', 'policy.v1.yaml');
    const policy = await fsPromises.readFile(policyFile, 'utf8');

    await onboarding.characters.importTemplate('apprentice-scout');
    // A campaign whose pinned policy file is missing cannot set up a live session.
    await fsPromises.rm(policyFile);
    await expect(onboarding.startSession()).rejects.toThrow('policy.v1.yaml');
    await expect(facade.resumeCampaign(campaignId)).rejects.toThrow('policy.v1.yaml');
    const failed = storage.campaign.sessions.listByCampaign(campaignId).at(0);

    await expect(facade.endSessionWithoutWrapUp(campaignId)).resolves.toEqual({
      ok: true,
      value: { id: failed?.id, title: 'Session 1' }
    });
    expect(sessionStatuses(storage, campaignId)).toEqual(['closed']);
    await expect(facade.endSessionWithoutWrapUp(campaignId)).resolves.toEqual({
      ok: false,
      error: { kind: 'no_open_session', campaignId }
    });
    await expect(facade.endSessionWithoutWrapUp('missing-campaign')).resolves.toEqual({
      ok: false,
      error: { kind: 'campaign_not_found', campaignId: 'missing-campaign' }
    });

    await fsPromises.writeFile(policyFile, policy);
    const next = expectSession(unwrap(await facade.resumeCampaign(campaignId)));

    expect(next.session.session.title).toBe('Session 2');
    expect(next.opening).toEqual({ text: 'Opening.' });
    expect(sessionStatuses(storage, campaignId)).toEqual(['open', 'closed']);
  });

  it('closes the session on end() even when the wrap-up fails', async () => {
    const dataDir = await createTempDir();
    const storage = inspect(dataDir);
    const facade = await open(dataDir, {
      agentRuntime: createScriptedAgentRuntime({
        respond: ({ input }) =>
          parseGmInput(input).lifecycleKind === 'session_wrap_up'
            ? Promise.reject(new Error('wrap-up failed'))
            : 'Opening: new_session'
      }).runtime
    });
    const onboarding = await createExampleCampaign(facade);

    await onboarding.characters.importTemplate('apprentice-scout');
    const { session } = unwrap(await onboarding.startSession());

    await expect(session.end()).resolves.toEqual({
      kind: 'wrap_up_failed',
      message: 'wrap-up failed'
    });
    expect(sessionStatuses(storage, onboarding.campaign.id)).toEqual(['closed']);
  });

  it('shares its application context with the sessions it opens, so closing the context releases them', async () => {
    const facade = await open(await createTempDir(), {
      agentRuntime: replyingRuntime('You arrive.')
    });
    const onboarding = await createExampleCampaign(facade);

    await onboarding.characters.importTemplate('apprentice-scout');
    const { session } = unwrap(await onboarding.startSession());

    await expect(session.getAudit()).resolves.toEqual(expect.any(Array));
    await facade.dispose();

    // The session has no connection of its own, so closing the facade's context releases it too.
    await expect(session.getAudit()).rejects.toThrow('database is not open');
  });
});
