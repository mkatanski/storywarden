import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import { expect } from '../support/expect.js';
import { createCliShell } from '../../src/app/shell.js';
import { createDatabase, runMigrations } from '../../src/db/database.js';
import { createCampaignRepository } from '../../src/db/repositories/campaign-repository.js';
import { createCharacterRepository } from '../../src/db/repositories/character-repository.js';
import { createSessionRepository } from '../../src/db/repositories/session-repository.js';
import { buildDefaultCampaignPolicyFileContents } from '../../src/policy/default-policy.js';
import { promiseTry } from '../../src/core/promise-try.js';

const tempDirs: string[] = [];

async function createTempDir() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'codex-dm-shell-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('createCliShell', () => {
  it('starts unattached, advertises shell entry points, and blocks play input', async () => {
    const dataDir = await createTempDir();
    const shell = createCliShell({
      OPENAI_API_KEY: 'test-key',
      CODEX_DM_DATA_DIR: dataDir
    });

    expect(shell.getWelcomeMessage()).toContain('/systems');
    expect(shell.getWelcomeMessage()).toContain('/campaign list');
    expect(shell.getWelcomeMessage()).toContain('/campaign create');
    expect(shell.getWelcomeMessage()).toContain('/campaign resume <campaign-id>');

    const help = await shell.handleInput('/campaign');

    expect(help.output).toContain('/campaign list');
    expect(help.output).toContain('/campaign create');
    expect(help.output).toContain('/campaign resume <campaign-id>');
    expect(help.output).toContain('/campaign end-session');
    expect(help.output).toContain('/campaign status');
    expect(help.output).toContain('/campaign draft <theme>');

    await expect(shell.handleInput('/campaign status')).resolves.toEqual({
      output: 'No active campaign. Use /campaign create or /campaign resume <campaign-id>.'
    });
    await expect(shell.handleInput('look around')).resolves.toEqual({
      output: 'No active session. Use /campaign create or /campaign resume <campaign-id>.'
    });
  });

  it('lists installed systems from the systems directory', async () => {
    const dataDir = await createTempDir();
    const shell = createCliShell({
      OPENAI_API_KEY: 'test-key',
      CODEX_DM_DATA_DIR: dataDir
    });

    await expect(shell.handleInput('/systems')).resolves.toEqual({
      output: expect.stringContaining('example-fantasy@0.2.0')
    });
  });

  it('reports an unknown campaign on resume and stays unattached', async () => {
    const dataDir = await createTempDir();
    const shell = createCliShell({
      OPENAI_API_KEY: 'test-key',
      CODEX_DM_DATA_DIR: dataDir
    });

    await expect(shell.handleInput('/campaign resume missing-campaign')).resolves.toEqual({
      output: 'Campaign not found: missing-campaign'
    });
    await expect(shell.handleInput('/campaign status')).resolves.toEqual({
      output: 'No active campaign. Use /campaign create or /campaign resume <campaign-id>.'
    });
    expect(shell.getState().phase).toBe('idle');
  });

  it('lists saved campaigns with their latest session summary when present', async () => {
    const dataDir = await createTempDir();
    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const sessions = createSessionRepository(db);

    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0',
      activePolicyVersion: 1
    });
    sessions.create({
      campaignId,
      title: 'Session 7'
    });

    const shell = createCliShell({
      OPENAI_API_KEY: 'test-key',
      CODEX_DM_DATA_DIR: dataDir
    });

    await expect(shell.handleInput('/campaign list')).resolves.toEqual({
      output: expect.stringContaining('Ashfall')
    });
    await expect(shell.handleInput('/campaign list')).resolves.toEqual({
      output: expect.stringContaining('latest-session=Session 7 [open]')
    });
  });

  it('guides campaign creation through the first character draft before starting play', async () => {
    const dataDir = await createTempDir();
    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const characters = createCharacterRepository(db);
    const shell = createCliShell(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: () => Promise.resolve('GM opening: The campfire gutters in the rain.'),
        generateCharacterSuggestion: () =>
          Promise.resolve({
            narrative: { origin: 'Road warden' },
            stepPrompt: 'Scout or Hedge Mage?',
            suggestedStepId: 'archetype'
          })
      }
    );

    expect((await shell.handleInput('/campaign create')).output).toContain('Choose a system');
    expect((await shell.handleInput('example-fantasy@0.2.0')).output).toContain('Campaign name');
    expect((await shell.handleInput('Misty Vale')).output).toContain('Play mode');
    expect((await shell.handleInput('solo')).output).toContain('/character create');
    expect((await shell.handleInput('/character create sharp-eyed traveler')).output).toContain(
      'Scout or Hedge Mage?'
    );
    expect((await shell.handleInput('/character choose scout')).output).toContain(
      'learned their craft'
    );
    expect((await shell.handleInput('/character choose Moss-road caravan child')).output).toContain(
      'GM opening: The campfire gutters in the rain.'
    );

    const campaignId = campaigns.list()[0]?.id;

    expect(campaignId).toBeTruthy();
    expect(campaignId ? characters.listSummaries(campaignId) : []).toHaveLength(1);
    await expect(shell.handleInput('/campaign status')).resolves.toEqual({
      output: expect.stringMatching(/^Campaign: .+\nSession: .+$/)
    });
  });

  it('starts a dnd5e-basic campaign from a bundled starter character', async () => {
    const dataDir = await createTempDir();
    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const characters = createCharacterRepository(db);
    const shell = createCliShell(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: () => Promise.resolve('GM opening: Briarbridge waits.')
      }
    );

    expect((await shell.handleInput('/campaign create')).output).toContain('Choose a system');
    expect((await shell.handleInput('dnd5e-basic@1.0.0')).output).toContain('Campaign name');
    expect((await shell.handleInput('Briarbridge')).output).toContain('Play mode');
    expect((await shell.handleInput('solo')).output).toContain('/character import');
    await expect(shell.handleInput('/character import ironvale-fighter')).resolves.toEqual({
      output: expect.stringContaining('GM opening: Briarbridge waits.')
    });

    const campaignId = campaigns.list()[0]?.id;

    expect(campaignId).toBeTruthy();
    expect(campaignId ? characters.listSummaries(campaignId) : []).toEqual([
      expect.objectContaining({
        displayName: 'Rowan Ironvale',
        summary: expect.arrayContaining(['Fighter'])
      })
    ]);
  });

  it('routes campaign resume back into onboarding when the campaign has no playable characters', async () => {
    const dataDir = await createTempDir();
    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const campaignId = campaigns.create({
      name: 'Empty Road',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0',
      activePolicyVersion: 1
    });
    await fs.mkdir(path.join(dataDir, 'campaigns', campaignId, 'policy'), { recursive: true });
    await fs.writeFile(
      path.join(dataDir, 'campaigns', campaignId, 'policy', 'policy.v1.yaml'),
      buildDefaultCampaignPolicyFileContents({
        locale: 'en',
        version: 1
      }),
      'utf8'
    );

    const shell = createCliShell(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: () => Promise.resolve('GM opening: The road waits.')
      }
    );

    await expect(shell.handleInput(`/campaign resume ${campaignId}`)).resolves.toEqual({
      output: expect.stringContaining('Create or import the first playable character')
    });
    await expect(shell.handleInput('/character import apprentice-scout')).resolves.toEqual({
      output: expect.stringContaining('GM opening: The road waits.')
    });
  });

  it('does not leave the shell half-attached when session opening fails', async () => {
    const dataDir = await createTempDir();
    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    const campaigns = createCampaignRepository(db);
    const sessions = createSessionRepository(db);
    const shell = createCliShell(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runLifecycleNarration: () =>
          promiseTry(() => {
            throw new Error('opening failed');
          })
      }
    );

    await shell.handleInput('/campaign create');
    await shell.handleInput('example-fantasy@0.2.0');
    await shell.handleInput('Ashfall');
    await shell.handleInput('solo');

    await expect(shell.handleInput('/character import apprentice-scout')).rejects.toThrow(
      'opening failed'
    );

    const campaignId = campaigns.list()[0]?.id;

    expect(campaignId).toBeTruthy();
    expect(
      campaignId ? sessions.listByCampaign(campaignId).map((session) => session.status) : []
    ).toEqual(['closed']);
    await expect(shell.handleInput('/campaign status')).resolves.toEqual({
      output: expect.stringMatching(/^Campaign: .+\nSession: none$/)
    });
    await expect(shell.handleInput('look around')).resolves.toEqual({
      output: 'No active session. Use /campaign create or /campaign resume <campaign-id>.'
    });
    await expect(shell.handleInput(`/campaign resume ${campaignId}`)).rejects.toThrow(
      'opening failed'
    );
    expect(
      campaignId ? sessions.listByCampaign(campaignId).map((session) => session.status) : []
    ).toEqual(['closed', 'closed']);
  });

  it('resumes an open session or creates a new one after closure', async () => {
    const dataDir = await createTempDir();
    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    const campaigns = createCampaignRepository(db);
    const sessions = createSessionRepository(db);
    const shell = createCliShell(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        generateDraft: ({ theme }) =>
          promiseTry(() => ({
            slug: 'storm-frontier',
            title: 'Storm Frontier',
            synopsis: `Built from ${theme}.`
          })),
        runNarration: () => Promise.resolve('unused'),
        runLifecycleNarration: (_input, context) =>
          promiseTry(() =>
            context.lifecycleKind === 'session_wrap_up'
              ? 'Wrap-up: The camp settles and the spoils are counted.'
              : `Opening: ${String(context.openingKind)}`
          )
      }
    );

    await shell.handleInput('/campaign create');
    await shell.handleInput('example-fantasy@0.2.0');
    await shell.handleInput('Ashfall');
    await shell.handleInput('solo');
    await shell.handleInput('/character import apprentice-scout');

    const campaignId = campaigns.list()[0]?.id;

    if (!campaignId) {
      throw new Error('Expected a persisted campaign id');
    }

    expect(sessions.listByCampaign(campaignId).map((session) => session.status)).toEqual(['open']);
    await expect(shell.handleInput('/campaign end-session')).resolves.toEqual({
      output: expect.stringContaining('Session ended.')
    });
    expect(sessions.listByCampaign(campaignId).map((session) => session.status)).toEqual([
      'closed'
    ]);

    const resumed = await shell.handleInput(`/campaign resume ${campaignId}`);

    expect(resumed.output).toContain('Opening: new_session');
    expect(sessions.listByCampaign(campaignId).map((session) => session.status)).toEqual([
      'open',
      'closed'
    ]);
    await expect(shell.handleInput('/campaign draft storm frontier')).resolves.toEqual({
      output: expect.stringContaining('Campaign drafted: Storm Frontier')
    });
  });

  it('carries the last closed session scene into the next campaign session', async () => {
    const dataDir = await createTempDir();
    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    const campaigns = createCampaignRepository(db);
    const sessions = createSessionRepository(db);
    const shell = createCliShell(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: () => Promise.resolve('unused'),
        runLifecycleNarration: (_input, context) =>
          promiseTry(() => {
            if (context.lifecycleKind === 'session_wrap_up') {
              return 'Wrap-up: The party pauses at the shrine threshold.';
            }

            return `Opening scene: ${context.contextPacket.scene.title}`;
          })
      }
    );

    await shell.handleInput('/campaign create');
    await shell.handleInput('example-fantasy@0.2.0');
    await shell.handleInput('Ashfall');
    await shell.handleInput('solo');
    await shell.handleInput('/character import apprentice-scout');

    const campaignId = campaigns.list()[0]?.id;
    const firstSession = campaignId ? sessions.listByCampaign(campaignId)[0] : null;

    if (!campaignId || !firstSession) {
      throw new Error('Expected persisted campaign and session');
    }

    sessions.setSceneState(firstSession.id, {
      locationId: 'shrine-threshold',
      title: 'Shrine Threshold',
      summary: 'The party waits at the cracked shrine doors.',
      activeNpcIds: [],
      openThreads: ['enter the lower shrine'],
      round: 0
    });

    await shell.handleInput('/campaign end-session');
    const resumed = await shell.handleInput(`/campaign resume ${campaignId}`);

    expect(resumed.output).toContain('Opening scene: Shrine Threshold');
  });

  it('closes the session even when GM wrap-up generation fails', async () => {
    const dataDir = await createTempDir();
    const shell = createCliShell(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: () => Promise.resolve('unused'),
        runLifecycleNarration: (_input, context) =>
          promiseTry(() => {
            if (context.lifecycleKind === 'session_wrap_up') {
              throw new Error('wrap-up failed');
            }

            return 'Opening: resume';
          })
      }
    );

    await shell.handleInput('/campaign create');
    await shell.handleInput('example-fantasy@0.2.0');
    await shell.handleInput('Ashfall');
    await shell.handleInput('solo');
    await shell.handleInput('/character import apprentice-scout');

    const end = await shell.handleInput('/campaign end-session');

    expect(end.output).toContain('wrap-up failed');
    expect(end.output).toContain('Session ended.');
    await expect(shell.handleInput('/campaign status')).resolves.toEqual({
      output: expect.stringContaining('Session: none')
    });
  });
});
