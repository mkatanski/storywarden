import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '../../src/core/types.js';
import { createPersistentToolRegistry } from '../../src/engine/persistent-tool-registry.js';
import { createCodexGmRuntime } from '../../src/gm/codex-gm.js';
import type { GmLifecycleContext, GmRunContext } from '../../src/gm/types.js';
import { createDatabase, runMigrations } from '../../src/db/database.js';

const tempDirs: string[] = [];

const subscriptionConfig: AppConfig = {
  provider: 'codex_subscription',
  openAiApiKey: undefined,
  model: 'gpt-5.4',
  modelReasoningEffort: 'xhigh',
  dataDir: '.codex-dm-data'
};

const baseContext: GmRunContext = {
  sessionId: 'session-1',
  turnId: 'turn-1',
  policyVersionId: 2,
  playMode: 'solo',
  checkpointLabels: ['before-bridge'],
  enginePolicy: {
    locale: 'pl',
    showDcs: false,
    allowHiddenRolls: true
  },
  policySummary: {
    version: 2,
    rollDisposition: 'standard',
    failForward: 'soft',
    informationGenerosity: 'medium',
    retreatSafetyValve: 'soft',
    rewardCadence: 'standard',
    narrationDensity: 'rich',
    npcWarmth: 'warm',
    kidSafetyLevel: 'cautious'
  },
  promptBundle: {
    gm_contract: 'Campaign override contract fragment.',
    gm_narration: 'Narration fragment for atmospheric pacing.',
    rules_rulings: 'Rules fragment for fair adjudication.'
  },
    contextPacket: {
      rules: [{ title: 'Rule', text: 'Always roll openly unless the table agrees otherwise.' }],
      scene: {
        locationId: 'bridge',
        title: 'Collapsed Bridge',
      summary: 'Rain lashes the ruined stone arches.',
      activeNpcIds: ['warden'],
      openThreads: ['cross the ravine'],
      round: 0
    },
      cadence: {
        activeEncounter: {
          encounterId: 'enc_1',
          activeCombatantId: 'pc_1',
          activeTurnNumber: 1,
        primaryCounter: {
          counterKey: 'round',
          value: 1
        },
        combatants: [],
        activeCombatantSlots: []
      },
      activeTravel: null,
        activeRest: null,
        elapsed: [],
        counters: []
      },
      narrative: {
        relationships: [],
        consequences: [],
        threads: [
          {
            id: 'thread-1',
            kind: 'bridge_tension',
            title: 'The bridge debt',
            subjectRefKind: 'character',
            subjectRefId: 'pc_1',
            targetRefKind: 'npc',
            targetRefId: 'warden',
            summary: 'The warden expects the bridge toll to be paid.',
            visibility: 'public',
            promotion: 'gm_context',
            status: 'open'
          }
        ],
        promotedContext: [
          {
            stateId: 'thread-1',
            stateType: 'thread',
            kind: 'bridge_tension',
            summary: 'The warden expects the bridge toll to be paid.',
            visibility: 'public',
            promotion: 'gm_context'
          }
        ]
      },
      party: [],
      recap: 'The party tracked the smugglers to the ravine.',
      recentDialogue: ['Player: I test the old rope.'],
      enginePolicy: {
        locale: 'pl',
      showDcs: false,
      allowHiddenRolls: true
    },
    policySummary: {
      version: 2,
      rollDisposition: 'standard',
      failForward: 'soft',
      informationGenerosity: 'medium',
      retreatSafetyValve: 'soft',
      rewardCadence: 'standard',
      narrationDensity: 'rich',
      npcWarmth: 'warm',
      kidSafetyLevel: 'cautious'
    }
  }
};

const baseLifecycleContext: GmLifecycleContext = {
  sessionId: 'session-1',
  lifecycleKind: 'session_opening',
  openingKind: 'resume',
  playMode: 'solo',
  checkpointLabels: [],
  enginePolicy: baseContext.enginePolicy,
  policySummary: baseContext.policySummary,
  promptBundle: {
    ...baseContext.promptBundle,
    session_opening: 'Start the session with a short recap and clear next pressure.'
  },
  contextPacket: baseContext.contextPacket
};

async function createTempDir() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'codex-dm-gm-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))
  );
});

describe('createCodexGmRuntime', () => {
  it('creates a constrained Codex thread, writes AGENTS.md, and injects prompt fragments, policy summary, and the session packet into each turn', async () => {
    const dataDir = await createTempDir();
    const run = vi.fn(async () => ({ finalResponse: 'The bridge groans but holds.' }));
    const startThread = vi.fn(() => ({ run }));
    const createClient = vi.fn(() => ({ startThread }));
    const runtime = createCodexGmRuntime(subscriptionConfig, {
      campaignId: 'campaign-1',
      dataDir,
      sessionId: 'session-1',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0'
    }, createClient);

    const text = await runtime.runTurn('I step onto the bridge.', baseContext);

    expect(text).toBe('The bridge groans but holds.');
    expect(createClient).toHaveBeenCalledWith(
      subscriptionConfig,
      expect.objectContaining({
        config: expect.objectContaining({
          developer_instructions: expect.stringMatching(
            /You are the sole GM[\s\S]*rules lookup[\s\S]*compendium lookup[\s\S]*play-bundle lookup/
          ),
          mcp_servers: {
            codex_dm: {
              args: expect.arrayContaining([
                expect.stringContaining('src/mcp/server.ts'),
                '--data-file',
                path.join(dataDir, 'codex-dm.sqlite'),
                '--campaign-id',
                'campaign-1',
                '--systems-root',
                expect.stringContaining(path.join('systems')),
                '--system-id',
                'example-fantasy',
                '--system-version',
                '0.2.0',
                '--session-id',
                'session-1',
                '--turn-context-file',
                path.join(dataDir, 'runtime', 'campaign-1', 'session-1', 'turn-context.json')
              ]),
              command: process.execPath
            }
          }
        })
      })
    );
    expect(startThread).toHaveBeenCalledWith(
      expect.objectContaining({
        networkAccessEnabled: false,
        sandboxMode: 'read-only',
        skipGitRepoCheck: true,
        workingDirectory: path.join(dataDir, 'runtime', 'campaign-1', 'session-1', 'codex')
      })
    );
    expect(run).toHaveBeenCalledWith(
      expect.stringContaining('Player input:\nI step onto the bridge.')
    );
    expect(run).toHaveBeenCalledWith(
      expect.stringContaining('update_scene_state')
    );
    expect(run).toHaveBeenCalledWith(
      expect.stringContaining('Session play mode: solo')
    );
    expect(run).toHaveBeenCalledWith(
      expect.stringContaining('"title": "Collapsed Bridge"')
    );
    expect(run).toHaveBeenCalledWith(
      expect.stringContaining('"encounterId": "enc_1"')
    );
    expect(run).toHaveBeenCalledWith(
      expect.stringContaining('"narrative": {')
    );
    expect(run).toHaveBeenCalledWith(
      expect.stringContaining('Campaign override contract fragment.')
    );
    expect(run).toHaveBeenCalledWith(
      expect.stringContaining('Runtime engine policy:')
    );
    expect(run).toHaveBeenCalledWith(
      expect.stringContaining('"allowHiddenRolls": true')
    );
    expect(run).toHaveBeenCalledWith(
      expect.stringContaining('"failForward": "soft"')
    );
    await expect(
      fs.readFile(
        path.join(dataDir, 'runtime', 'campaign-1', 'session-1', 'codex', 'AGENTS.md'),
        'utf8'
      )
    ).resolves.toContain('You are the sole GM');
    await expect(
      fs.readFile(
        path.join(dataDir, 'runtime', 'campaign-1', 'session-1', 'turn-context.json'),
        'utf8'
      )
    ).resolves.toBe(JSON.stringify({ turnId: 'turn-1', policyVersionId: 2 }));
  });

  it('runs lifecycle prompts without a player turn envelope', async () => {
    const dataDir = await createTempDir();
    const run = vi.fn(async () => ({ finalResponse: 'The embers wake as the watch begins.' }));
    const startThread = vi.fn(() => ({ run }));
    const createClient = vi.fn(() => ({ startThread }));
    const runtime = createCodexGmRuntime(
      subscriptionConfig,
      {
        campaignId: 'campaign-1',
        dataDir,
        sessionId: 'session-1',
        systemModuleId: 'example-fantasy',
        systemModuleVersion: '0.2.0'
      },
      createClient
    );

    const text = await runtime.runLifecycle('Open the resumed session.', baseLifecycleContext);

    expect(text).toBe('The embers wake as the watch begins.');
    expect(run).toHaveBeenCalledWith(expect.stringContaining('Lifecycle kind: session_opening'));
    expect(run).toHaveBeenCalledWith(expect.not.stringContaining('Player input:'));
    expect(run).toHaveBeenCalledWith(expect.stringContaining('Lifecycle request:'));
    expect(run).toHaveBeenCalledWith(expect.stringContaining('Opening kind: resume'));
  });

  it('rejects system module versions that escape the systems root in the persistent registry', async () => {
    const dataDir = await createTempDir();
    const dataFile = path.join(dataDir, 'codex-dm.sqlite');
    const db = createDatabase(dataFile);
    runMigrations(db);
    const systemsRoot = fileURLToPath(new URL('../../systems/', import.meta.url));

    expect(() =>
      createPersistentToolRegistry({
        campaignId: 'campaign-1',
        dataFile,
        systemsRoot,
        systemId: 'example-fantasy',
        systemVersion: '../../outside',
        sessionId: 'session-1'
      })
    ).toThrowError(/escapes systems root/);
  });

  it('rejects session ids that are not a single safe path segment', async () => {
    const dataDir = await createTempDir();
    const createClient = vi.fn(() => ({
      startThread: vi.fn(() => ({
        run: vi.fn(async () => ({ finalResponse: 'unused' }))
      }))
    }));

    expect(() =>
      createCodexGmRuntime(
        subscriptionConfig,
        {
          campaignId: 'campaign-1',
          dataDir,
          sessionId: '../escape',
          systemModuleId: 'example-fantasy',
          systemModuleVersion: '0.2.0'
        },
        createClient
      )
    ).toThrowError(/sessionId must be a single safe path segment/);
  });
});
