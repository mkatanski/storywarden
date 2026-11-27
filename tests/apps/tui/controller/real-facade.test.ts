import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import { expect } from '../../../support/expect.js';
import { createTuiController, type TuiController } from '#apps/tui/controller/create-controller.js';
import type { Reply } from '#apps/tui/controller/state.js';
import { AppScope } from '#use-cases/scopes/app-scope.js';
import {
  openStorywarden,
  type AppPaths,
  type Storywarden,
  type StorywardenOptions
} from '#use-cases/index.js';
import { testAppPaths } from '../../../support/app-paths.js';
import { parseGmInput } from '../../../support/gm-input.js';
import { createScriptedAgentRuntime } from '../../../support/scripted-agent-runtime.js';

const CHARACTER_ONBOARDING =
  'Create or import the first playable character before the campaign can start. Use /character create <prompt> or /character import <template-id>.';
const NO_ACTIVE_CAMPAIGN =
  'No active campaign. Use /campaign create or /campaign resume <campaign-id>.';

const system = (text: string): Reply => ({ role: 'system', text });
const gm = (text: string): Reply => ({ role: 'gm', text });

const tempDirs: string[] = [];
const openFacades: Storywarden[] = [];
const openStorages: AppScope[] = [];

async function createTempDir() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'codex-dm-tui-real-facade-'));
  tempDirs.push(dir);
  return dir;
}

/** The facade on the repository's systems and MCP server bundle, with the test's injections. */
function open(dataDir: string, injected: Omit<StorywardenOptions, keyof AppPaths>) {
  const storywarden = openStorywarden(
    { OPENAI_API_KEY: 'test-key', CODEX_DM_DATA_DIR: dataDir },
    { ...testAppPaths, ...injected }
  );
  openFacades.push(storywarden);
  return { storywarden, controller: createTuiController(storywarden) };
}

/** A second connection to the same database, to read what the facade wrote. */
function inspect(dataDir: string) {
  const storage = AppScope.open(path.join(dataDir, 'codex-dm.sqlite'));
  openStorages.push(storage);
  return storage;
}

/** The one element of `items`; throws when there is none or more than one. */
function only<T>(items: T[], what: string): T {
  const item = items.at(0);

  if (items.length !== 1 || item === undefined) {
    throw new Error(`Expected exactly one ${what}`);
  }

  return item;
}

function onlyCampaignId(storywarden: Storywarden): string {
  return only(storywarden.listCampaigns(), 'campaign').id;
}

function onlyCharacterId(storage: AppScope, campaignId: string): string {
  return only(storage.actors.characters.listSummaries(campaignId), 'character').id;
}

/** Walks the creation dialog up to character onboarding of an example-fantasy campaign. */
async function createCampaignThroughDialog(controller: TuiController, name: string) {
  await expect(controller.submit('/campaign create')).resolves.toEqual([
    system(
      'Choose a system by typing <system-id>@<version>. Start with /systems if you need a list.'
    )
  ]);
  await expect(controller.submit('example-fantasy@0.2.0')).resolves.toEqual([
    system('Campaign name?')
  ]);
  await expect(controller.submit(name)).resolves.toEqual([
    system('Play mode? (solo, kids, mixed)')
  ]);
  await expect(controller.submit('mixed')).resolves.toEqual([system(CHARACTER_ONBOARDING)]);
}

afterEach(async () => {
  for (const storywarden of openFacades.splice(0)) {
    storywarden.dispose();
  }

  for (const storage of openStorages.splice(0)) {
    storage.db.close();
  }

  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('the TUI controller on the real facade', () => {
  it('creates a campaign through the dialog, imports a character, and opens the session', async () => {
    const dataDir = await createTempDir();
    const storage = inspect(dataDir);
    const scripted = createScriptedAgentRuntime({
      respond: ({ input }) => {
        const parsed = parseGmInput(input);

        if (parsed.kind === 'turn') {
          return `GM: ${parsed.request}`;
        }

        return parsed.lifecycleKind === 'session_wrap_up'
          ? 'Wrap-up: The camp settles.'
          : `Opening: ${String(parsed.openingKind)}`;
      }
    });
    const { storywarden, controller } = open(dataDir, { agentRuntime: scripted.runtime });

    await expect(controller.submit('/systems')).resolves.toEqual([
      {
        role: 'system',
        text: expect.stringContaining(
          'Example Fantasy (example-fantasy@0.2.0) | default=en | locales=en, pl'
        )
      }
    ]);
    await createCampaignThroughDialog(controller, 'Misty Vale');

    const campaignId = onlyCampaignId(storywarden);

    expect(controller.getView()).toEqual({
      phase: 'campaign_create:character',
      activeCampaign: { id: campaignId, name: 'Misty Vale' },
      activeSession: undefined,
      systemModule: { id: 'example-fantasy', version: '0.2.0' },
      playMode: 'mixed',
      onboardingStep: 'character'
    });
    await expect(controller.submit('/campaign status')).resolves.toEqual([
      system(`Campaign: ${campaignId}\nSession: none`)
    ]);

    const imported = await controller.submit('/character import apprentice-scout');

    expect(imported).toEqual([
      system(`Character imported: ${onlyCharacterId(storage, campaignId)}`),
      gm('Opening: new_session')
    ]);

    const session = only(storage.campaign.sessions.listByCampaign(campaignId), 'session');

    expect(session).toMatchObject({ title: 'Session 1', status: 'open' });
    expect(controller.getView()).toEqual({
      phase: 'session',
      activeCampaign: { id: campaignId, name: 'Misty Vale' },
      activeSession: { id: session.id, title: 'Session 1' },
      systemModule: { id: 'example-fantasy', version: '0.2.0' },
      playMode: 'mixed',
      onboardingStep: undefined
    });
    await expect(controller.submit('/campaign status')).resolves.toEqual([
      system(`Campaign: ${campaignId}\nSession: ${session.id}`)
    ]);
    await expect(controller.submit('I look around the camp.')).resolves.toEqual([
      gm('GM: I look around the camp.')
    ]);
    await expect(controller.submit('/rules initiative')).resolves.toEqual([
      system('Rule: Initiative (initiative)')
    ]);
    await expect(controller.submit('/checkpoint before the vault')).resolves.toEqual([
      system('Checkpoint saved: before the vault')
    ]);
    await expect(controller.submit('/campaign end-session')).resolves.toEqual([
      gm('Wrap-up: The camp settles.'),
      system('Session ended.')
    ]);
    expect(storage.campaign.sessions.get(session.id)?.status).toBe('closed');
    expect(controller.getView().phase).toBe('idle');
    await expect(controller.submit('/campaign status')).resolves.toEqual([
      system(NO_ACTIVE_CAMPAIGN)
    ]);
  });

  it('recovers with /campaign resume after the opening fails at the end of onboarding', async () => {
    const dataDir = await createTempDir();
    const storage = inspect(dataDir);
    let openingFails = true;
    const scripted = createScriptedAgentRuntime({
      respond: ({ input }) =>
        openingFails
          ? Promise.reject(new Error('opening failed'))
          : `Opening: ${String(parseGmInput(input).openingKind)}`
    });
    const { storywarden, controller } = open(dataDir, { agentRuntime: scripted.runtime });

    await createCampaignThroughDialog(controller, 'Ashfall');

    const campaignId = onlyCampaignId(storywarden);
    const imported = await controller.submit('/character import apprentice-scout');

    expect(imported).toEqual([
      system(`Character imported: ${onlyCharacterId(storage, campaignId)}`),
      system('Error: opening failed')
    ]);
    expect(storage.campaign.sessions.listByCampaign(campaignId).map((row) => row.status)).toEqual([
      'closed'
    ]);
    expect(controller.getView()).toEqual({
      phase: 'idle',
      activeCampaign: undefined,
      activeSession: undefined,
      systemModule: undefined,
      playMode: undefined,
      onboardingStep: undefined
    });
    await expect(controller.submit('/campaign status')).resolves.toEqual([
      system(NO_ACTIVE_CAMPAIGN)
    ]);

    openingFails = false;

    await expect(controller.submit(`/campaign resume ${campaignId}`)).resolves.toEqual([
      gm('Opening: new_session')
    ]);

    const sessions = storage.campaign.sessions.listByCampaign(campaignId);

    expect(sessions.map((row) => [row.title, row.status])).toEqual([
      ['Session 2', 'open'],
      ['Session 1', 'closed']
    ]);
    expect(controller.getView()).toMatchObject({
      phase: 'session',
      activeCampaign: { id: campaignId, name: 'Ashfall' },
      activeSession: { id: sessions[0]?.id, title: 'Session 2' }
    });
  });
});
