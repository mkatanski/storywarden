import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLiveSession } from '../../src/app/bootstrap.js';
import { createDatabase, runMigrations } from '../../src/db/database.js';
import { createCanonRepository } from '../../src/db/repositories/canon-repository.js';
import { createCampaignRepository } from '../../src/db/repositories/campaign-repository.js';
import { createEventLog } from '../../src/memory/event-log.js';
import type { GmRunContext } from '../../src/gm/types.js';

const tempDirs: string[] = [];

async function createTempDir() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'codex-dm-live-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))
  );
});

describe('createLiveSession', () => {
  it('persists event log, recap, and checkpoints across restarts', async () => {
    const dataDir = await createTempDir();
    const firstSession = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: async (input, context) => {
          expect(context.contextPacket.recap).toBe('');
          expect(context.contextPacket.recentDialogue).toEqual(['Player: Enter the flooded ruins.']);
          return `Narrated: ${input}`;
        }
      }
    );
    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    const campaigns = createCampaignRepository(db);

    expect(campaigns.get('default-campaign')).toEqual(
      expect.objectContaining({
        systemModuleId: 'example-fantasy',
        systemModuleVersion: '0.2.0',
        locale: 'en',
        activePolicyVersion: 1
      })
    );

    const firstTurn = await firstSession.handleInput('Enter the flooded ruins.');
    const checkpoint = await firstSession.handleInput('/checkpoint before-door');

    expect(firstTurn.output).toBe('Narrated: Enter the flooded ruins.');
    expect(checkpoint.output).toContain('Checkpoint saved');
    expect(checkpoint.checkpoint).toEqual({
      id: expect.any(String),
      label: 'before-door'
    });
    await expect(fs.stat(path.join(dataDir, 'codex-dm.sqlite'))).resolves.toBeDefined();

    const restartedSession = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: async (_input, context) => {
          expect(context.contextPacket.recap).toContain('Player: Enter the flooded ruins.');
          expect(context.contextPacket.recentDialogue).toEqual([
            'Player: Enter the flooded ruins.',
            'GM: Narrated: Enter the flooded ruins.',
            'Player: Continue deeper.'
          ]);
          expect(context.checkpointLabels).toContain('before-door');
          return 'Continued';
        }
      }
    );

    const secondTurn = await restartedSession.handleInput('Continue deeper.');

    expect(secondTurn.output).toBe('Continued');
    expect(restartedSession.listEvents(10).map((event) => event.kind)).toEqual(
      expect.arrayContaining(['player_input', 'gm_response', 'checkpoint_saved'])
    );
    await expect(
      fs.readFile(
        path.join(
          dataDir,
          'campaigns',
          'default-campaign',
          'policy',
          'policy.v1.yaml'
        ),
        'utf8'
      )
    ).resolves.toContain('version: 1');
  });

  it('supports character import, creation draft, export, and reload commands', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        generateCharacterSuggestion: async () => ({
          narrative: { origin: 'Moss-road caravan child' },
          stepPrompt: 'Scout or Hedge Mage?',
          suggestedStepId: 'archetype'
        }),
        runNarration: async () => 'unused'
      }
    );

    const importResult = await session.handleInput('/character import apprentice-scout');
    expect(importResult.output).toContain('Character imported');

    const createResult = await session.handleInput('/character create sharp-eyed traveler');
    expect(createResult.output).toContain('Scout or Hedge Mage?');

    const chooseResult = await session.handleInput('/character choose scout');
    expect(chooseResult.output).toContain('Ask where the character learned their craft.');

    const finishResult = await session.handleInput(
      '/character choose Moss-road caravan child'
    );
    expect(finishResult.output).toContain('Character draft completed:');

    const listResult = await session.handleInput('/character list');
    expect(listResult.output).toContain('Tamsin Vale');
    expect(listResult.output).toContain('Unnamed');

    const exportResult = await session.handleInput('/character export');
    expect(exportResult.output).toContain('.yaml');

    const exportPath = exportResult.output.split(': ').at(-1);

    if (!exportPath) {
      throw new Error('Expected export output to include a file path');
    }

    await fs.writeFile(
      exportPath,
      `identity:\n  name: Tamsin Vale\n  archetype: Scout\nnarrative:\n  origin: River watch\nmechanics:\n  core:\n    focus: awareness\nresources:\n  stamina:\n    current: 6\n    max: 6\n`,
      'utf8'
    );

    const reloadResult = await session.handleInput('/character reload');
    expect(reloadResult.output).toContain('Character reloaded');
  });

  it('hydrates a live session from the pinned system module and locale policy', async () => {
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
      locale: 'pl',
      activePolicyVersion: 2
    });

    await fs.mkdir(path.join(dataDir, 'campaigns', campaignId, 'policy'), {
      recursive: true
    });
    await fs.writeFile(
      path.join(dataDir, 'campaigns', campaignId, 'policy', 'policy.v2.yaml'),
      `version: 2
engine:
  showDcs: false
  allowHiddenRolls: true
  locale: pl
prompt:
  failForward: soft
  dmStyle: grim_focus
  informationGenerosity: medium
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
        runNarration: async (_input, context) => {
          expect(context.locale).toBe('pl');
          expect(context.policySummary).toEqual({
            showDcs: false,
            failForward: 'soft',
            dmStyle: 'grim_focus'
          });
          expect(context.promptBundle.gm_contract).toContain('Jestes');
          expect(context.contextPacket.locale).toBe('pl');
          expect(context.contextPacket.policy).toEqual({
            showDcs: false,
            failForward: 'soft',
            dmStyle: 'grim_focus'
          });
          return 'ok';
        }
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

  it('restores persisted scene state into the next GM context packet', async () => {
    const dataDir = await createTempDir();
    const firstSession = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: async (input, _context, helpers) => {
          await helpers.registry.execute('update_scene_state', {
            locationId: 'flooded-ruins',
            title: 'Flooded Ruins',
            summary: `Scene updated after: ${input}`,
            activeNpcIds: ['keeper'],
            openThreads: ['open the sealed door'],
            round: 1
          });
          return 'Scene updated';
        }
      }
    );

    await firstSession.handleInput('Set the opening scene.');

    const restartedSession = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: async (_input, context) => {
          expect(context.contextPacket.scene).toEqual({
            locationId: 'flooded-ruins',
            title: 'Flooded Ruins',
            summary: 'Scene updated after: Set the opening scene.',
            activeNpcIds: ['keeper'],
            openThreads: ['open the sealed door'],
            round: 1
          });
          return 'Loaded persisted scene';
        }
      }
    );

    const turn = await restartedSession.handleInput('What do I see?');

    expect(turn.output).toBe('Loaded persisted scene');
  });

  it('generates campaign drafts from the live terminal session and promotes them to canon', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        generateDraft: async ({ theme, playMode }) => ({
          slug: 'bell-of-tides',
          title: `The Bell of Tides (${playMode})`,
          synopsis: `Built from ${theme}.`
        }),
        runNarration: async (input) => `Narrated: ${input}`
      }
    );

    const result = await session.handleInput('/campaign mysterious ruins');

    expect(result.output).toContain('Campaign drafted: The Bell of Tides (solo)');
    await expect(
      fs.readFile(
        path.join(
          dataDir,
          'campaigns',
          'default-campaign',
          'bell-of-tides',
          'campaign.md'
        ),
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

  it('returns a clear empty message for /audit when no hidden mechanics exist', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: async (input) => `Narrated: ${input}`
      }
    );

    await expect(session.handleInput('/audit')).resolves.toEqual({
      output: 'Audit: no hidden mechanics recorded yet.'
    });
  });

  it('returns serialized hidden mechanics for /audit', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: async (input) => `Narrated: ${input}`
      }
    );
    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    const eventLog = createEventLog(db);

    eventLog.append(session.sessionId, 'gm_response', { text: 'Visible narration' });
    eventLog.append(
      session.sessionId,
      'dc_assigned',
      { dc: 15, label: 'Survival' },
      'owner_audit'
    );
    eventLog.append(session.sessionId, 'gm_roll', { total: 18 }, 'gm_hidden');

    const result = await session.handleInput('/audit');

    expect(result.output).toBe(`Audit: ${JSON.stringify(
      [
        {
          kind: 'dc_assigned',
          payload: { dc: 15, label: 'Survival' },
          visibility: 'owner_audit'
        },
        {
          kind: 'gm_roll',
          payload: { total: 18 },
          visibility: 'gm_hidden'
        }
      ],
      null,
      2
    )}`);
  });

  it('keeps older hidden audit entries visible after more than 20 public events', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: async (input) => `Narrated: ${input}`
      }
    );
    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    const eventLog = createEventLog(db);

    eventLog.append(
      session.sessionId,
      'dc_assigned',
      { dc: 15, label: 'Survival' },
      'owner_audit'
    );

    for (let index = 1; index <= 21; index++) {
      eventLog.append(session.sessionId, 'gm_response', { text: `Public ${index}` });
    }

    const result = await session.handleInput('/audit');

    expect(result.output).toBe(`Audit: ${JSON.stringify(
      [
        {
          kind: 'dc_assigned',
          payload: { dc: 15, label: 'Survival' },
          visibility: 'owner_audit'
        }
      ],
      null,
      2
    )}`);
  });

  it('isolates scene context and checkpoint labels across campaigns in the same data directory', async () => {
    const dataDir = await createTempDir();
    const firstSession = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        campaignId: 'campaign-a',
        generateDraft: async ({ theme, playMode }) => ({
          slug: 'unused-a',
          title: `${theme}-${playMode}`,
          synopsis: 'unused'
        }),
        runNarration: async (input, _context, helpers) => {
          await helpers.registry.execute('update_scene_state', {
            locationId: 'campaign-a-ruins',
            title: 'Campaign A Ruins',
            summary: `Scene from ${input}`,
            activeNpcIds: ['npc-a'],
            openThreads: ['recover the relic'],
            round: 2
          });
          return 'A response';
        }
      }
    );

    await firstSession.handleInput('Begin campaign A.');
    await firstSession.handleInput('/checkpoint alpha');

    const secondSession = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        campaignId: 'campaign-b',
        generateDraft: async ({ theme, playMode }) => ({
          slug: 'unused-b',
          title: `${theme}-${playMode}`,
          synopsis: 'unused'
        }),
        runNarration: async (_input, context) => {
          expect(context.contextPacket.recap).toBe('');
          expect(context.contextPacket.scene).toEqual({
            locationId: 'camp',
            title: 'At Camp',
            summary: 'The party regroups while the next scene takes shape.',
            activeNpcIds: [],
            openThreads: [],
            round: 0
          });
          expect(context.checkpointLabels).not.toContain('alpha');
          return 'B response';
        }
      }
    );

    await secondSession.handleInput('Begin campaign B.');
  });

  it('stores campaign drafts in campaign-specific directories', async () => {
    const dataDir = await createTempDir();
    const sharedDraft = async ({ playMode }: { theme: string; playMode: string }) => ({
      slug: 'shared-slug',
      title: `Shared Draft (${playMode})`,
      synopsis: 'A shared story seed.'
    });
    const firstSession = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        campaignId: 'campaign-a',
        generateDraft: sharedDraft,
        runNarration: async (input) => `Narrated: ${input}`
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
        runNarration: async (input) => `Narrated: ${input}`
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

  it('uses the injected GM runtime when narration is not overridden directly', async () => {
    const dataDir = await createTempDir();
    const runTurn = vi.fn(async (_input: string, context: GmRunContext) => {
      expect(context.contextPacket.recentDialogue).toEqual(['Player: Scout the bridge.']);
      return 'Codex runtime response';
    });
    const createGmRuntime = vi.fn(() => ({ runTurn }));
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        createGmRuntime
      }
    );

    const result = await session.handleInput('Scout the bridge.');

    expect(result.output).toBe('Codex runtime response');
    expect(createGmRuntime).toHaveBeenCalledTimes(1);
  });

  it('persists resolution_resolved events from the live registry', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: async (_input, _context, helpers) => {
          await helpers.registry.execute('resolve_check', {
            profileId: 'stealth',
            actorCharacterId: 'pc-1',
            actor: { source: 'hidden_roll', seed: 7 },
            target: {
              kind: 'dc',
              value: 12,
              visibility: 'hidden'
            }
          });
          return 'resolved';
        }
      }
    );

    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    db.prepare(
      `
        INSERT INTO runtime_characters (
          id,
          campaign_id,
          system_module_id,
          system_module_version,
          kind,
          sheet_version,
          module_sheet_json,
          derived_cache_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `
    ).run(
      'pc-1',
      'default-campaign',
      'example-fantasy',
      '0.2.0',
      'player',
      1,
      '{}',
      JSON.stringify({
        checks: {
          stealth: { total: 5 }
        }
      })
    );

    await expect(session.handleInput('Test the lock.')).resolves.toEqual({
      output: 'resolved'
    });

    const events = createEventLog(db).listOwnerAudit(session.sessionId);

    expect(events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'resolution_resolved',
          visibility: 'gm_hidden'
        })
      ])
    );
  });

  it('supports passive resolution through the live registry without changing tool names', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: async (_input, _context, helpers) => {
          const result = await helpers.registry.execute('resolve_check', {
            profileId: 'stealth',
            actorCharacterId: 'pc-1',
            actor: {
              source: 'passive',
              reasonCode: 'passive_threshold_met'
            },
            target: {
              kind: 'dc',
              value: 14,
              visibility: 'hidden'
            }
          });

          expect(result).toMatchObject({
            sourceOfResolution: 'passive',
            classification: 'success'
          });

          return 'passive-ok';
        }
      }
    );

    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    db.prepare(
      `
        INSERT INTO runtime_characters (
          id,
          campaign_id,
          system_module_id,
          system_module_version,
          kind,
          sheet_version,
          module_sheet_json,
          derived_cache_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `
    ).run(
      'pc-1',
      'default-campaign',
      'example-fantasy',
      '0.2.0',
      'player',
      1,
      '{}',
      JSON.stringify({
        checks: {
          stealth: {
            total: 5,
            passive: 15
          }
        }
      })
    );

    await expect(session.handleInput('Search the room carefully.')).resolves.toEqual({
      output: 'passive-ok'
    });
  });

  it('rejects resolution characters outside the active campaign or pinned module version', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: async (input, _context, helpers) => {
          const actorCharacterId =
            input === 'wrong campaign' ? 'pc-other-campaign' : 'pc-other-version';

          await helpers.registry.execute('resolve_check', {
            profileId: 'stealth',
            actorCharacterId,
            actor: { source: 'rolled', seed: 7 },
            target: {
              kind: 'dc',
              value: 12,
              visibility: 'public'
            }
          });

          return 'resolved';
        }
      }
    );

    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    const campaigns = createCampaignRepository(db);

    campaigns.ensure({
      id: 'other-campaign',
      name: 'Other Campaign',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0',
      locale: 'en',
      activePolicyVersion: 1
    });

    const insertRuntimeCharacter = db.prepare(
      `
        INSERT INTO runtime_characters (
          id,
          campaign_id,
          system_module_id,
          system_module_version,
          kind,
          sheet_version,
          module_sheet_json,
          derived_cache_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `
    );

    insertRuntimeCharacter.run(
      'pc-other-campaign',
      'other-campaign',
      'example-fantasy',
      '0.2.0',
      'player',
      1,
      '{}',
      JSON.stringify({
        checks: {
          stealth: { total: 5 }
        }
      })
    );
    insertRuntimeCharacter.run(
      'pc-other-version',
      'default-campaign',
      'example-fantasy',
      '9.9.9',
      'player',
      1,
      '{}',
      JSON.stringify({
        checks: {
          stealth: { total: 5 }
        }
      })
    );

    await expect(session.handleInput('wrong campaign')).rejects.toThrowError(
      'Resolution character not found: pc-other-campaign'
    );
    await expect(session.handleInput('wrong version')).rejects.toThrowError(
      'Resolution character not found: pc-other-version'
    );
  });
});
