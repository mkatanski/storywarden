import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import YAML from 'yaml';
import { afterEach, describe, it, vi } from 'vitest';
import { expect } from '../support/expect.js';
import { createLiveSession } from '../../src/app/bootstrap.js';
import { createDatabase, runMigrations } from '../../src/db/database.js';
import { buildDefaultCampaignPolicyFileContents } from '../../src/policy/default-policy.js';
import { createCanonRepository } from '../../src/db/repositories/canon-repository.js';
import { createCadenceStateRepository } from '../../src/db/repositories/cadence-state-repository.js';
import { createCampaignRepository } from '../../src/db/repositories/campaign-repository.js';
import { createCharacterDerivedStateRepository } from '../../src/db/repositories/character-derived-state-repository.js';
import { createCharacterRepository } from '../../src/db/repositories/character-repository.js';
import { createEncounterEntityRepository } from '../../src/db/repositories/encounter-entity-repository.js';
import { createExplanationRepository } from '../../src/db/repositories/explanation-repository.js';
import { createNarrativeConsequenceRepository } from '../../src/db/repositories/narrative-consequence-repository.js';
import { createPendingNarrativeInfluenceRepository } from '../../src/db/repositories/pending-narrative-influence-repository.js';
import { createSessionRepository } from '../../src/db/repositories/session-repository.js';
import { createRelationshipStateRepository } from '../../src/db/repositories/relationship-state-repository.js';
import { createRuntimeSubjectEffectRepository } from '../../src/db/repositories/runtime-subject-effect-repository.js';
import { createRuntimeSubjectResourceRepository } from '../../src/db/repositories/runtime-subject-resource-repository.js';
import { createNarrativeThreadRepository } from '../../src/db/repositories/narrative-thread-repository.js';
import { createTurnRepository } from '../../src/db/repositories/turn-repository.js';
import { createEventLog } from '../../src/memory/event-log.js';
import type { GmRunContext } from '../../src/gm/types.js';
import { createPersistentToolRegistry } from '../../src/engine/persistent-tool-registry.js';
import { promiseTry } from '../../src/core/promise-try.js';

const tempDirs: string[] = [];
const tempSystemRoots: string[] = [];

async function createTempDir() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'codex-dm-live-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
  await Promise.all(
    tempSystemRoots.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))
  );
});

async function createCapabilityEnabledRepoSystem() {
  const systemId = `advancement-derived-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const version = '0.0.1';
  const sourceRoot = path.join(process.cwd(), 'systems', 'example-fantasy', '0.2.0');
  const systemRoot = path.join(process.cwd(), 'systems', systemId);
  const targetRoot = path.join(systemRoot, version);
  const modulePath = path.join(targetRoot, 'module.yaml');

  tempSystemRoots.push(systemRoot);
  await fs.cp(sourceRoot, targetRoot, { recursive: true });

  const moduleDocument = YAML.parse(await fs.readFile(modulePath, 'utf8')) as Record<
    string,
    unknown
  >;
  moduleDocument.id = systemId;
  moduleDocument.version = version;
  moduleDocument.capabilities = {
    families: ['rules_compendium_access', 'advancement_derived_actor_state'],
    advancementDerivedActorState: {
      provider: 'dnd5e_srd_v1',
      config: 'capabilities/advancement-derived-state.yaml'
    }
  };

  await fs.mkdir(path.join(targetRoot, 'capabilities'), { recursive: true });
  await fs.writeFile(modulePath, YAML.stringify(moduleDocument), 'utf8');
  await fs.writeFile(
    path.join(targetRoot, 'capabilities', 'advancement-derived-state.yaml'),
    [
      'canonicalAdvancementPath: /mechanics/advancement',
      'lookupRoles: {}',
      'compatibility:',
      '  derivedCacheLayout: dnd5e_srd_v1'
    ].join('\n'),
    'utf8'
  );

  const definitionsPath = path.join(targetRoot, 'compendium', 'definitions.yaml');
  const definitions = YAML.parse(await fs.readFile(definitionsPath, 'utf8')) as {
    kinds: Array<Record<string, unknown>>;
  };
  definitions.kinds.push({
    id: 'creature',
    dataSchema: 'schema/creature.schema.yaml',
    filterableFacetKeys: ['role']
  });
  await fs.writeFile(definitionsPath, YAML.stringify(definitions), 'utf8');
  await fs.writeFile(
    path.join(targetRoot, 'compendium', 'schema', 'creature.schema.yaml'),
    ['type: object', 'additionalProperties: true'].join('\n'),
    'utf8'
  );

  const recordsPath = path.join(targetRoot, 'compendium', 'records.yaml');
  const recordsDocument = YAML.parse(await fs.readFile(recordsPath, 'utf8')) as {
    records: Array<Record<string, unknown>>;
  };
  recordsDocument.records.push({
    kind: 'creature',
    id: 'wolf',
    name: 'Wolf',
    aliases: [],
    summary: 'A lean hunting wolf.',
    text: 'A fast predator that fights with tooth and momentum.',
    tags: ['beast'],
    facets: [
      {
        key: 'role',
        type: 'string',
        value: 'skirmisher'
      }
    ],
    linkedRules: [{ kind: 'rules_section', id: 'initiative' }],
    relationships: [],
    source: [{ sourceId: 'core_rules', citation: 'Core Rules', locator: 'Wolf' }],
    data: {
      defense: {
        armor_class: 13
      }
    }
  });
  await fs.writeFile(recordsPath, YAML.stringify(recordsDocument), 'utf8');

  const profilesPath = path.join(targetRoot, 'resolution', 'profiles.yaml');
  const profilesDocument = YAML.parse(await fs.readFile(profilesPath, 'utf8')) as {
    profiles: Array<Record<string, unknown>>;
  };
  const longswordAttack = profilesDocument.profiles.find(
    (profile) => profile.id === 'longsword_attack'
  );

  if (longswordAttack && typeof longswordAttack.target === 'object' && longswordAttack.target) {
    (longswordAttack.target as Record<string, unknown>).source = 'module_sheet';
  }

  await fs.writeFile(profilesPath, YAML.stringify(profilesDocument), 'utf8');

  return {
    systemId,
    systemVersion: version
  };
}

function createSpellGrantLookup(powerId: string) {
  return {
    resolveTrackRef: () => ({ kind: 'class' as const, id: 'cleric' }),
    resolveNumericScale: () => 2,
    resolveGrantedAccess: () => [{ kind: 'spell' as const, id: powerId }]
  };
}

describe('createLiveSession', () => {
  it('emits a GM-first session opening without creating a normal turn', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: () => Promise.resolve('unused'),
        runLifecycleNarration: (_input, context) =>
          promiseTry(() => `Lifecycle: ${context.lifecycleKind}/${context.openingKind ?? 'none'}`)
      }
    );

    const result = await session.runSessionOpening('resume');

    expect(result.output).toBe('Lifecycle: session_opening/resume');
    expect(session.listEvents(20)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'session_opening_started',
          payload: expect.objectContaining({ openingKind: 'resume' })
        }),
        expect.objectContaining({
          kind: 'session_briefing_generated',
          payload: expect.objectContaining({
            openingKind: 'resume',
            text: 'Lifecycle: session_opening/resume'
          })
        }),
        expect.objectContaining({
          kind: 'session_opening_completed',
          payload: expect.objectContaining({
            openingKind: 'resume',
            text: 'Lifecycle: session_opening/resume'
          })
        })
      ])
    );
    expect(session.listEvents(20).map((event) => event.kind)).not.toEqual(
      expect.arrayContaining(['player_input', 'gm_response'])
    );
  });

  it('adapts session openings through runNarration when no lifecycle override is provided', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: (_input, context) => promiseTry(() => `turn=${context.turnId.length}`)
      }
    );

    await expect(session.runSessionOpening('resume')).resolves.toEqual({
      output: expect.stringMatching(/^turn=\d+$/)
    });
  });

  it('emits wrap-up lifecycle events and does not create a normal turn for wrap-up', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: () => Promise.resolve('unused'),
        runLifecycleNarration: () => Promise.resolve('Wrap-up complete.')
      }
    );

    const result = await session.runSessionWrapUp();

    expect(result.output).toBe('Wrap-up complete.');
    expect(session.listEvents(20)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'session_wrap_up_started' }),
        expect.objectContaining({ kind: 'session_wrap_up_completed' })
      ])
    );
    expect(session.listEvents(20).map((event) => event.kind)).not.toEqual(
      expect.arrayContaining(['player_input', 'gm_response'])
    );
  });

  it('persists event log, recap, and checkpoints across restarts', async () => {
    const dataDir = await createTempDir();
    const firstSession = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: (input, context) =>
          promiseTry(() => {
            expect(context.contextPacket.recap).toBe('');
            expect(context.contextPacket.recentDialogue).toEqual([
              'Player: Enter the flooded ruins.'
            ]);
            return `Narrated: ${input}`;
          })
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
        runNarration: (_input, context) =>
          promiseTry(() => {
            expect(context.contextPacket.recap).toContain('Player: Enter the flooded ruins.');
            expect(context.contextPacket.recentDialogue).toEqual([
              'Player: Enter the flooded ruins.',
              'GM: Narrated: Enter the flooded ruins.',
              'Player: Continue deeper.'
            ]);
            expect(context.checkpointLabels).toContain('before-door');
            return 'Continued';
          })
      }
    );

    const secondTurn = await restartedSession.handleInput('Continue deeper.');

    expect(secondTurn.output).toBe('Continued');
    expect(restartedSession.listEvents(10).map((event) => event.kind)).toEqual(
      expect.arrayContaining(['player_input', 'gm_response', 'checkpoint_saved'])
    );
    await expect(
      fs.readFile(
        path.join(dataDir, 'campaigns', 'default-campaign', 'policy', 'policy.v1.yaml'),
        'utf8'
      )
    ).resolves.toEqual(expect.stringContaining('schemaVersion: 1'));
    await expect(
      fs.readFile(
        path.join(dataDir, 'campaigns', 'default-campaign', 'policy', 'policy.v1.yaml'),
        'utf8'
      )
    ).resolves.toEqual(expect.stringContaining('engine:\n  locale: en'));
    await expect(
      fs.readFile(
        path.join(dataDir, 'campaigns', 'default-campaign', 'policy', 'policy.v1.yaml'),
        'utf8'
      )
    ).resolves.toEqual(expect.stringContaining('judgment:\n  rollDisposition: standard'));
    await expect(
      fs.readFile(
        path.join(dataDir, 'campaigns', 'default-campaign', 'policy', 'policy.v1.yaml'),
        'utf8'
      )
    ).resolves.toEqual(expect.stringContaining('tone:\n  narrationDensity: balanced'));
  });

  it('supports character import, creation draft, export, and reload commands', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        generateCharacterSuggestion: () =>
          Promise.resolve({
            narrative: { origin: 'Moss-road caravan child' },
            stepPrompt: 'Scout or Hedge Mage?',
            suggestedStepId: 'archetype'
          }),
        runNarration: () => Promise.resolve('unused')
      }
    );

    const importResult = await session.handleInput('/character import apprentice-scout');
    expect(importResult.output).toContain('Character imported');

    const createResult = await session.handleInput('/character create sharp-eyed traveler');
    expect(createResult.output).toContain('Scout or Hedge Mage?');

    const chooseResult = await session.handleInput('/character choose scout');
    expect(chooseResult.output).toContain('Ask where the character learned their craft.');

    const finishResult = await session.handleInput('/character choose Moss-road caravan child');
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
      `identity:\n  name: Tamsin Vale\n  archetype: Scout\nnarrative:\n  origin: River watch\nmechanics:\n  core:\n    focus: awareness\n`,
      'utf8'
    );

    const reloadResult = await session.handleInput('/character reload');
    expect(reloadResult.output).toContain('Character reloaded');

    const reconciliationEvents = session
      .listEvents(100)
      .filter((event) => event.kind === 'character_state_reconciled');

    expect(reconciliationEvents).toHaveLength(3);
    expect(reconciliationEvents.map((event) => event.payload)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          trigger: 'imported',
          characterId: expect.any(String),
          initializedResources: ['stamina']
        }),
        expect.objectContaining({
          trigger: 'created',
          characterId: expect.any(String),
          initializedResources: ['stamina']
        }),
        expect.objectContaining({
          trigger: 'reloaded',
          characterId: expect.any(String)
        })
      ])
    );
  });

  it('scopes live-session character surfaces to the pinned module coordinates', async () => {
    let matchingCharacterId: string | null = null;
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: (input, context) =>
          promiseTry(() => {
            if (input === 'Check the scoped party.') {
              expect(context.contextPacket.party).toEqual([
                expect.objectContaining({
                  id: matchingCharacterId,
                  displayName: 'Mira'
                })
              ]);
            }

            return 'unused';
          })
      }
    );

    const firstImport = await session.handleInput('/character import apprentice-scout');
    const mismatchedCharacterId = firstImport.output.split(': ').at(-1);

    if (!mismatchedCharacterId) {
      throw new Error('Expected first import output to include a character id');
    }

    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    db.prepare(
      `UPDATE runtime_characters
       SET system_module_version = '9.9.9'
       WHERE id = ?`
    ).run(mismatchedCharacterId);

    const secondImport = await session.handleInput('/character import apprentice-scout');
    matchingCharacterId = secondImport.output.split(': ').at(-1) ?? null;

    if (!matchingCharacterId) {
      throw new Error('Expected second import output to include a character id');
    }

    const listResult = await session.handleInput('/character list');
    expect(listResult.output.split('\n')).toEqual(['Tamsin Vale: Scout | Border watch apprentice']);

    const checkpointResult = await session.handleInput('/checkpoint scoped-party');
    const checkpoint = db
      .prepare(
        `SELECT snapshot_json AS snapshotJson
         FROM checkpoints
         WHERE id = ?`
      )
      .get(checkpointResult.checkpoint?.id) as { snapshotJson: string };
    expect(JSON.parse(checkpoint.snapshotJson)).toMatchObject({
      party: [
        {
          id: matchingCharacterId,
          displayName: 'Tamsin Vale'
        }
      ]
    });

    const exportResult = await session.handleInput('/character export');
    const exportPath = exportResult.output.split(': ').at(-1);

    expect(exportPath).toContain(`${matchingCharacterId}.yaml`);

    if (!exportPath) {
      throw new Error('Expected export output to include a file path');
    }

    await fs.writeFile(
      exportPath,
      `identity:\n  name: Mira\n  archetype: Scout\nnarrative:\n  origin: River watch\nmechanics:\n  core:\n    focus: awareness\n`,
      'utf8'
    );

    const reloadResult = await session.handleInput('/character reload');
    expect(reloadResult.output).toBe('Character reloaded: Mira');

    await session.handleInput('Check the scoped party.');
  });

  it('rolls back imported character writes when reconciliation audit append fails', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: () => Promise.resolve('unused')
      }
    );
    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);

    db.exec(`
      CREATE TRIGGER abort_character_reconciled_event
      BEFORE INSERT ON event_log
      WHEN NEW.kind = 'character_state_reconciled'
      BEGIN
        SELECT RAISE(FAIL, 'event log unavailable');
      END;
    `);

    await expect(session.handleInput('/character import apprentice-scout')).rejects.toThrow(
      /event log unavailable/
    );

    expect(db.prepare('SELECT COUNT(*) AS count FROM runtime_characters').get()).toEqual({
      count: 0
    });
    expect(
      db.prepare('SELECT COUNT(*) AS count FROM runtime_subject_resource_states').get()
    ).toEqual({
      count: 0
    });
    expect(
      db
        .prepare(
          `SELECT COUNT(*) AS count
         FROM event_log
         WHERE session_id = ?
           AND kind IN ('character_imported', 'character_state_reconciled')`
        )
        .get(session.sessionId)
    ).toEqual({
      count: 0
    });
  });

  it('rolls back completed draft writes when reconciliation audit append fails', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        generateCharacterSuggestion: () =>
          Promise.resolve({
            narrative: { origin: 'Moss-road caravan child' },
            stepPrompt: 'Scout or Hedge Mage?',
            suggestedStepId: 'archetype'
          }),
        runNarration: () => Promise.resolve('unused')
      }
    );
    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);

    await session.handleInput('/character create sharp-eyed traveler');
    await session.handleInput('/character choose scout');

    db.exec(`
      CREATE TRIGGER abort_character_reconciled_event
      BEFORE INSERT ON event_log
      WHEN NEW.kind = 'character_state_reconciled'
      BEGIN
        SELECT RAISE(FAIL, 'event log unavailable');
      END;
    `);

    await expect(session.handleInput('/character choose Moss-road caravan child')).rejects.toThrow(
      /event log unavailable/
    );

    expect(db.prepare('SELECT COUNT(*) AS count FROM runtime_characters').get()).toEqual({
      count: 0
    });
    expect(
      db.prepare('SELECT COUNT(*) AS count FROM runtime_subject_resource_states').get()
    ).toEqual({
      count: 0
    });
    expect(
      db
        .prepare(
          `SELECT COUNT(*) AS count
         FROM event_log
         WHERE session_id = ?
           AND kind IN ('character_created', 'character_state_reconciled')`
        )
        .get(session.sessionId)
    ).toEqual({
      count: 0
    });
    expect(
      db
        .prepare(
          `SELECT COUNT(*) AS count
         FROM event_log
         WHERE session_id = ?
           AND kind = 'character_creation_started'`
        )
        .get(session.sessionId)
    ).toEqual({
      count: 1
    });
  });

  it('reconciles existing campaign characters into runtime state on startup without spamming repeat events', async () => {
    const dataDir = await createTempDir();
    let characterId = '';

    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: () => Promise.resolve('unused')
      }
    );

    const importResult = await session.handleInput('/character import apprentice-scout');
    characterId = importResult.output.split(': ').at(-1) ?? '';
    expect(characterId).toBeTruthy();

    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    db.prepare(
      `DELETE FROM runtime_subject_resource_states
       WHERE subject_kind = 'character' AND subject_id = ?`
    ).run(characterId);

    const restartedSession = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: async (_input, _context, helpers) => {
          const runtimeState = (await helpers.registry.execute('get_character_runtime_state', {
            characterId
          })) as {
            resources: Array<{ resourceId: string; currentValue: number; maxValue: number }>;
          };

          expect(runtimeState.resources).toEqual([
            expect.objectContaining({
              resourceId: 'stamina',
              currentValue: 6,
              maxValue: 6
            })
          ]);

          return 'startup reconciled';
        }
      }
    );

    const startupEventsAfterFirstRestart = restartedSession
      .listEvents(100)
      .filter(
        (event) =>
          event.kind === 'character_state_reconciled' &&
          (event.payload as { trigger?: string }).trigger === 'startup'
      );

    expect(startupEventsAfterFirstRestart).toEqual([
      expect.objectContaining({
        payload: expect.objectContaining({
          characterId,
          trigger: 'startup',
          initializedResources: ['stamina'],
          clampedResources: [],
          maxValueChangedResources: [],
          visibilityChangedResources: []
        })
      })
    ]);

    await expect(restartedSession.handleInput('Check runtime state.')).resolves.toEqual({
      output: 'startup reconciled'
    });

    const secondRestart = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: () => Promise.resolve('unchanged')
      }
    );

    expect(
      secondRestart
        .listEvents(100)
        .filter(
          (event) =>
            event.kind === 'character_state_reconciled' &&
            (event.payload as { trigger?: string }).trigger === 'startup'
        )
    ).toHaveLength(1);
  });

  it('skips startup reconciliation for campaign characters outside the active module version', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: () => Promise.resolve('unused')
      }
    );

    const importResult = await session.handleInput('/character import apprentice-scout');
    const characterId = importResult.output.split(': ').at(-1) ?? '';
    expect(characterId).toBeTruthy();

    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    db.prepare(
      `UPDATE runtime_characters
       SET system_module_version = '9.9.9'
       WHERE id = ?`
    ).run(characterId);
    db.prepare(
      `DELETE FROM runtime_subject_resource_states
       WHERE subject_kind = 'character' AND subject_id = ?`
    ).run(characterId);

    const restartedSession = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: () => Promise.resolve('unchanged')
      }
    );

    expect(
      restartedSession
        .listEvents(100)
        .filter(
          (event) =>
            event.kind === 'character_state_reconciled' &&
            (event.payload as { characterId?: string; trigger?: string }).characterId ===
              characterId &&
            (event.payload as { trigger?: string }).trigger === 'startup'
        )
    ).toEqual([]);
    expect(
      db
        .prepare(
          `SELECT COUNT(*) AS count
         FROM runtime_subject_resource_states
         WHERE subject_kind = 'character' AND subject_id = ?`
        )
        .get(characterId)
    ).toEqual({
      count: 0
    });
  });

  it('routes runtime resource, effect, expiry, and recovery tools through the live session and keeps hidden changes in /audit', async () => {
    const dataDir = await createTempDir();
    let characterId = '';

    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: async (_input, _context, helpers) => {
          const runtimeState = (await helpers.registry.execute('get_character_runtime_state', {
            characterId
          })) as {
            characterId: string;
            resources: Array<{ resourceId: string; currentValue: number; maxValue: number }>;
            effects: Array<{ id: string }>;
          };

          expect(runtimeState).toMatchObject({
            characterId,
            resources: [
              {
                resourceId: 'stamina',
                currentValue: 6,
                maxValue: 6
              }
            ],
            effects: []
          });

          const spent = (await helpers.registry.execute('spend_resource', {
            characterId,
            resourceId: 'stamina',
            amount: 2,
            reasonCode: 'ability_used'
          })) as {
            after: { currentValue: number };
          };
          expect(spent.after.currentValue).toBe(4);

          const restored = (await helpers.registry.execute('restore_resource', {
            characterId,
            resourceId: 'stamina',
            amount: 1,
            reasonCode: 'catch_breath'
          })) as {
            after: { currentValue: number };
          };
          expect(restored.after.currentValue).toBe(5);

          const set = (await helpers.registry.execute('set_resource_value', {
            characterId,
            resourceId: 'stamina',
            value: 3,
            reasonCode: 'gm_adjustment'
          })) as {
            after: { currentValue: number };
          };
          expect(set.after.currentValue).toBe(3);

          const applied = (await helpers.registry.execute('apply_effect', {
            characterId,
            effectId: 'watchful_focus',
            reasonCode: 'ability_used',
            state: { source: 'test' }
          })) as {
            effectStateId: string;
          };
          expect(applied.effectStateId).toEqual(expect.any(String));

          const expiry = (await helpers.registry.execute('evaluate_effect_expiry', {
            characterId,
            context: {
              kind: 'step_advanced',
              counter: 'round',
              amount: 10
            }
          })) as {
            expiringEffectIds: string[];
            durationUpdates: Array<{ effectStateId: string }>;
          };
          expect(expiry.expiringEffectIds).toEqual([applied.effectStateId]);
          expect(expiry.durationUpdates).toEqual([]);

          const expired = (await helpers.registry.execute('expire_effects', {
            effectStateIds: expiry.expiringEffectIds,
            durationUpdates: expiry.durationUpdates,
            reasonCode: 'duration_elapsed'
          })) as {
            expiredEffectIds: string[];
          };
          expect(expired.expiredEffectIds).toEqual([applied.effectStateId]);

          const secondEffect = (await helpers.registry.execute('apply_effect', {
            characterId,
            effectId: 'watchful_focus',
            reasonCode: 'ability_used'
          })) as {
            effectStateId: string;
          };

          const removed = (await helpers.registry.execute('remove_effect', {
            effectStateId: secondEffect.effectStateId,
            reasonCode: 'effect_removed'
          })) as {
            effectStateId: string;
          };
          expect(removed.effectStateId).toBe(secondEffect.effectStateId);

          const recovery = (await helpers.registry.execute('apply_recovery', {
            characterId,
            recoveryId: 'breather',
            context: {
              elapsed: {
                unit: 'minute',
                amount: 10
              },
              interrupted: false
            },
            reasonCode: 'short_rest'
          })) as {
            resourceChanges: Array<{ after: { currentValue: number } }>;
          };
          expect(recovery.resourceChanges[0]?.after.currentValue).toBe(6);

          return 'Runtime tools executed';
        }
      }
    );

    const importResult = await session.handleInput('/character import apprentice-scout');
    characterId = importResult.output.split(': ').at(-1) ?? '';
    expect(characterId).toBeTruthy();

    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    db.prepare(
      `UPDATE runtime_subject_resource_states
       SET visibility = 'gm_hidden'
       WHERE subject_kind = 'character' AND subject_id = ? AND resource_id = 'stamina'`
    ).run(characterId);

    await expect(session.handleInput('Run runtime tools.')).resolves.toEqual({
      output: 'Runtime tools executed'
    });

    const runtimeEvents = session
      .listEvents(100)
      .filter((event) =>
        [
          'resource_state_changed',
          'effect_state_changed',
          'effects_expired',
          'recovery_applied'
        ].includes(event.kind)
      );

    expect(runtimeEvents.map((event) => event.kind)).toEqual(
      expect.arrayContaining([
        'resource_state_changed',
        'effect_state_changed',
        'effects_expired',
        'recovery_applied'
      ])
    );
    expect(runtimeEvents.filter((event) => event.kind === 'resource_state_changed')).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          visibility: 'gm_hidden',
          payload: expect.objectContaining({
            characterId,
            resourceId: 'stamina'
          })
        })
      ])
    );
    expect(runtimeEvents).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'resource_state_changed',
          turnId: expect.any(String),
          policyVersionId: 1
        }),
        expect.objectContaining({
          kind: 'effect_state_changed',
          turnId: expect.any(String),
          policyVersionId: 1
        }),
        expect.objectContaining({
          kind: 'effects_expired',
          turnId: expect.any(String),
          policyVersionId: 1
        }),
        expect.objectContaining({
          kind: 'recovery_applied',
          turnId: expect.any(String),
          policyVersionId: 1
        })
      ])
    );

    const turnIds = new Set(runtimeEvents.map((event) => event.turnId));
    expect(turnIds.size).toBe(1);

    const auditResult = await session.handleInput('/audit');
    expect(auditResult.output).toContain('"kind": "resource_state_changed"');
    expect(auditResult.output).toContain('"visibility": "gm_hidden"');
  });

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

  it('derives granted power access for collection tools from advancement outputs in live sessions', async () => {
    const dataDir = await createTempDir();
    const dataFile = path.join(dataDir, 'codex-dm.sqlite');
    const db = createDatabase(dataFile);
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const characters = createCharacterRepository(db);
    const campaignId = 'campaign-derived-state';
    const { systemId, systemVersion } = await createCapabilityEnabledRepoSystem();
    const characterId = 'pc_cleric_1';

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

    characters.upsert({
      id: characterId,
      campaignId,
      systemModuleId: systemId,
      systemModuleVersion: systemVersion,
      kind: 'player',
      sheetVersion: 1,
      moduleSheet: {
        identity: {
          name: 'Seren',
          archetype: 'Cleric'
        },
        mechanics: {
          advancement: {
            tracks: [
              {
                trackId: 'class_progression',
                rank: 1,
                selections: [],
                breakpointIds: []
              }
            ]
          }
        }
      },
      derivedCache: {
        displayName: 'Seren',
        summary: ['Cleric']
      }
    });

    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        campaignId,
        advancementDerivedStateLookup: createSpellGrantLookup('bless'),
        runNarration: async (_input, _context, helpers) => {
          await expect(
            helpers.registry.execute('list_power_state', {
              owner: { kind: 'character', id: characterId }
            })
          ).resolves.toEqual({
            granted: [
              {
                owner: { kind: 'character', id: characterId },
                powerRef: { kind: 'spell', id: 'bless' },
                source: 'lookup'
              }
            ],
            prepared: []
          });

          await expect(
            helpers.registry.execute('prepare_power', {
              owner: { kind: 'character', id: characterId },
              powerRef: { kind: 'spell', id: 'bless' }
            })
          ).resolves.toEqual({
            owner: { kind: 'character', id: characterId },
            powerRef: { kind: 'spell', id: 'bless' },
            preparedAt: expect.any(String)
          });

          await expect(
            helpers.registry.execute('list_power_state', {
              owner: { kind: 'character', id: characterId }
            })
          ).resolves.toEqual({
            granted: [
              {
                owner: { kind: 'character', id: characterId },
                powerRef: { kind: 'spell', id: 'bless' },
                source: 'lookup'
              }
            ],
            prepared: [
              {
                owner: { kind: 'character', id: characterId },
                powerRef: { kind: 'spell', id: 'bless' },
                preparedAt: expect.any(String)
              }
            ]
          });

          return 'prepared';
        }
      }
    );

    await expect(session.handleInput('Prepare Bless.')).resolves.toEqual({
      output: 'prepared'
    });
    expect(session.listEvents(20)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'power_prepared',
          payload: expect.objectContaining({
            owner: { kind: 'character', id: characterId },
            powerRef: { kind: 'spell', id: 'bless' }
          })
        })
      ])
    );
  });

  it('refreshes dnd5e derived mechanics from owned collection mutations in live sessions', async () => {
    const dataDir = await createTempDir();
    const dataFile = path.join(dataDir, 'codex-dm.sqlite');
    const db = createDatabase(dataFile);
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const characters = createCharacterRepository(db);
    const derivedState = createCharacterDerivedStateRepository(db);
    const campaignId = 'campaign-dnd-owned-refresh';
    const characterId = 'pc_cleric_1';

    campaigns.ensure({
      id: campaignId,
      name: 'D&D Owned Refresh',
      playMode: 'solo',
      systemModuleId: 'dnd5e-basic',
      systemModuleVersion: '1.0.0',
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
    characters.upsert({
      id: characterId,
      campaignId,
      systemModuleId: 'dnd5e-basic',
      systemModuleVersion: '1.0.0',
      kind: 'player',
      sheetVersion: 1,
      moduleSheet: {
        identity: {
          name: 'Elian',
          className: 'Cleric',
          species: 'Dwarf',
          background: 'Acolyte'
        },
        mechanics: {
          level: 3,
          advancement: {
            tracks: [
              {
                trackId: 'class_progression',
                rank: 3,
                selections: [{ kind: 'subclass', id: 'life_domain' }],
                breakpointIds: []
              }
            ]
          },
          abilities: {
            strength: 14,
            dexterity: 8,
            constitution: 14,
            intelligence: 10,
            wisdom: 17,
            charisma: 12
          },
          equipped: {
            armor: 'chain_shirt',
            shield: null,
            weapons: ['mace']
          },
          preparedSpells: ['bless']
        }
      },
      derivedCache: {
        displayName: 'Elian',
        summary: ['Cleric'],
        defense: {
          armorClass: 12
        }
      }
    });
    derivedState.upsert({
      characterId,
      advancementState: {
        tracks: []
      },
      document: {
        providerId: 'dnd5e_srd_v1',
        providerVersion: '1',
        sourceSheetVersion: 1,
        compiledAt: '2026-04-24T12:00:00.000Z',
        outputs: [
          {
            kind: 'access_ref',
            id: 'prepared_spell',
            ref: { kind: 'spell', id: 'bless' }
          }
        ]
      }
    });

    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        campaignId,
        advancementDerivedStateLookup: createSpellGrantLookup('bless'),
        runNarration: async (_input, _context, helpers) => {
          const item = (await helpers.registry.execute('grant_owned_item', {
            owner: { kind: 'character', id: characterId },
            itemRef: { kind: 'item', id: 'chain_mail' },
            quantity: 1
          })) as { id: string };

          await helpers.registry.execute('set_owned_item_location', {
            itemInstanceId: item.id,
            location: 'equipped',
            assignmentKey: 'armor'
          });

          return 'equipped';
        }
      }
    );

    await expect(session.handleInput('Equip the chain mail.')).resolves.toEqual({
      output: 'equipped'
    });
    expect(characters.get(characterId)?.derivedCache).toEqual(
      expect.objectContaining({
        defense: expect.objectContaining({
          armorClass: 16
        })
      })
    );
  });

  it('keeps owned collections stable while encounter entities are instantiated and removed in live sessions', async () => {
    const dataDir = await createTempDir();
    const dataFile = path.join(dataDir, 'codex-dm.sqlite');
    const db = createDatabase(dataFile);
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const cadenceState = createCadenceStateRepository(db);
    const characters = createCharacterRepository(db);
    const derivedState = createCharacterDerivedStateRepository(db);
    const entities = createEncounterEntityRepository(db);
    const resources = createRuntimeSubjectResourceRepository(db);
    const effects = createRuntimeSubjectEffectRepository(db);
    const campaignId = 'campaign-derived-state';
    const { systemId, systemVersion } = await createCapabilityEnabledRepoSystem();
    const characterId = 'pc_cleric_1';
    let entityId = '';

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

    characters.upsert({
      id: characterId,
      campaignId,
      systemModuleId: systemId,
      systemModuleVersion: systemVersion,
      kind: 'player',
      sheetVersion: 1,
      moduleSheet: {
        identity: {
          name: 'Seren',
          archetype: 'Cleric'
        },
        narrative: {
          origin: 'Temple watch'
        },
        mechanics: {
          advancement: {
            tracks: []
          }
        }
      },
      derivedCache: {
        displayName: 'Seren',
        summary: ['Cleric']
      }
    });
    derivedState.upsert({
      characterId,
      advancementState: {
        tracks: []
      },
      document: {
        providerId: 'dnd5e_srd_v1',
        providerVersion: '1',
        sourceSheetVersion: 1,
        compiledAt: '2026-04-22T12:00:00.000Z',
        outputs: [
          {
            kind: 'access_ref',
            id: 'prepared_spell',
            ref: { kind: 'spell', id: 'bless' }
          }
        ]
      }
    });

    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        campaignId,
        advancementDerivedStateLookup: createSpellGrantLookup('bless'),
        runNarration: async (_input, _context, helpers) => {
          const item = (await helpers.registry.execute('grant_owned_item', {
            owner: { kind: 'character', id: characterId },
            itemRef: { kind: 'item', id: 'mace' },
            quantity: 1
          })) as { id: string };

          await helpers.registry.execute('set_owned_item_location', {
            itemInstanceId: item.id,
            location: 'assigned',
            assignmentKey: 'main_hand'
          });
          await helpers.registry.execute('prepare_power', {
            owner: { kind: 'character', id: characterId },
            powerRef: { kind: 'spell', id: 'bless' }
          });
          await helpers.registry.execute('start_combat', {
            encounterId: 'enc_1',
            counterKey: 'round',
            combatants: [
              {
                combatantId: characterId,
                displayName: 'Seren',
                subject: { kind: 'character', id: characterId },
                sideKey: 'party'
              }
            ],
            initiativeOrder: [{ combatantId: characterId, rank: 1, score: 14 }],
            activeCombatantId: characterId
          });

          const entity = (await helpers.registry.execute('instantiate_encounter_entity', {
            encounterId: 'enc_1',
            blueprintRef: { kind: 'creature', id: 'wolf' },
            displayNameOverride: 'Hungry Wolf',
            sideKey: 'foes'
          })) as { id: string; displayName: string };
          entityId = entity.id;

          await helpers.registry.execute('add_combatant', {
            encounterId: 'enc_1',
            combatantId: entity.id,
            displayName: entity.displayName,
            subject: { kind: 'encounter_entity', id: entity.id },
            sideKey: 'foes'
          });

          resources.upsert({
            subject: { kind: 'encounter_entity', id: entity.id },
            resourceId: 'hp',
            currentValue: 11,
            maxValue: 11,
            visibility: 'public'
          });
          effects.create({
            id: 'fx_wolf_1',
            subject: { kind: 'encounter_entity', id: entity.id },
            effectId: 'pack_tactics',
            status: 'active',
            visibility: 'public',
            durationJson: JSON.stringify({ kind: 'indefinite' }),
            stateJson: '{}',
            appliedAt: '2026-04-22T12:10:00.000Z'
          });

          await helpers.registry.execute('remove_encounter_entity', {
            entityId: entity.id,
            reasonCode: 'fled'
          });

          return 'runtime ok';
        }
      }
    );

    await expect(session.handleInput('Run runtime proof.')).resolves.toEqual({
      output: 'runtime ok'
    });
    expect(entityId).toBeTruthy();
    expect(
      db
        .prepare(
          `SELECT location, assignment_key AS assignmentKey
           FROM owned_item_instances
           WHERE owner_kind = 'character' AND owner_id = ?`
        )
        .get(characterId)
    ).toEqual({
      location: 'assigned',
      assignmentKey: 'main_hand'
    });
    expect(
      db
        .prepare(
          `SELECT power_ref_id AS powerRefId
           FROM prepared_power_states
           WHERE owner_kind = 'character' AND owner_id = ?`
        )
        .get(characterId)
    ).toEqual({
      powerRefId: 'bless'
    });
    expect(entities.get(entityId)).toMatchObject({
      id: entityId,
      status: 'removed'
    });
    expect(resources.listBySubject({ kind: 'encounter_entity', id: entityId })).toEqual([]);
    expect(effects.listActiveBySubject({ kind: 'encounter_entity', id: entityId })).toEqual([]);
    expect(cadenceState.listEncounterCombatants('enc_1')).toEqual([
      expect.objectContaining({
        combatantId: characterId,
        subject: { kind: 'character', id: characterId }
      })
    ]);
  });

  it('restores persisted scene state into the next GM context packet', async () => {
    const dataDir = await createTempDir();
    const campaignId = 'default-campaign';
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

    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    const characters = createCharacterRepository(db);
    const relationships = createRelationshipStateRepository(db);
    const consequences = createNarrativeConsequenceRepository(db);
    const threads = createNarrativeThreadRepository(db);

    characters.upsert({
      id: 'pc_1',
      campaignId,
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0',
      kind: 'player',
      sheetVersion: 1,
      moduleSheet: {},
      derivedCache: {
        displayName: 'Nim',
        summary: ['Scout']
      }
    });

    relationships.upsert({
      id: 'rel-1',
      campaignId,
      kind: 'trust',
      sourceRefKind: 'character',
      sourceRefId: 'pc_1',
      targetRefKind: 'npc',
      targetRefId: 'keeper',
      summary: 'The keeper trusts Nim.',
      visibility: 'public',
      promotion: 'gm_context',
      status: 'active',
      strengthValue: 2,
      rankKey: null
    });

    consequences.create({
      id: 'con-1',
      campaignId,
      kind: 'campaign_clock',
      subjectRefKind: 'campaign',
      subjectRefId: campaignId,
      targetRefKind: 'campaign',
      targetRefId: campaignId,
      scope: 'campaign',
      summary: 'The floodwaters keep rising.',
      detailJson: JSON.stringify({ clock: 2 }),
      visibility: 'owner_audit',
      promotion: 'mechanical_candidate',
      status: 'active'
    });

    threads.create({
      id: 'thread-1',
      campaignId,
      kind: 'mystery',
      title: 'Who sealed the door?',
      subjectRefKind: 'location',
      subjectRefId: 'flooded-ruins',
      targetRefKind: 'npc',
      targetRefId: 'keeper',
      summary: 'The sealed door matters to the keeper.',
      visibility: 'public',
      promotion: 'none',
      status: 'open'
    });

    const restartedSession = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: (_input, context) =>
          promiseTry(() => {
            expect(context.contextPacket.scene).toEqual({
              locationId: 'flooded-ruins',
              title: 'Flooded Ruins',
              summary: 'Scene updated after: Set the opening scene.',
              activeNpcIds: ['keeper'],
              openThreads: ['open the sealed door'],
              round: 1
            });
            expect(context.contextPacket.narrative.relationships).toEqual([
              expect.objectContaining({
                id: 'rel-1',
                sourceRefId: 'pc_1',
                targetRefId: 'keeper'
              })
            ]);
            expect(context.contextPacket.narrative.consequences).toEqual([
              expect.objectContaining({
                id: 'con-1',
                promotion: 'mechanical_candidate'
              })
            ]);
            expect(context.contextPacket.narrative.threads).toEqual([
              expect.objectContaining({
                id: 'thread-1',
                title: 'Who sealed the door?'
              })
            ]);
            expect(context.contextPacket.narrative.promotedContext).toEqual(
              expect.arrayContaining([
                expect.objectContaining({
                  stateId: 'rel-1',
                  promotion: 'gm_context'
                }),
                expect.objectContaining({
                  stateId: 'con-1',
                  promotion: 'mechanical_candidate'
                })
              ])
            );
            return 'Loaded persisted scene';
          })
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

  it('returns a clear empty message for /audit when no hidden mechanics exist', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: (input) => promiseTry(() => `Narrated: ${input}`)
      }
    );

    await expect(session.handleInput('/audit')).resolves.toEqual({
      output: 'Audit: no hidden mechanics recorded yet.'
    });
  });

  it('returns structured explanation envelopes for /audit', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: (input) => promiseTry(() => `Narrated: ${input}`)
      }
    );

    await session.handleInput('Open the sealed door.');

    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    const turns = createTurnRepository(db);
    const explanations = createExplanationRepository(db);
    const latestTurn = turns.getLatestForSession(session.sessionId);

    if (!latestTurn) {
      throw new Error('Expected a recorded turn');
    }

    explanations.create({
      explanationRef: 'exp-hidden-dc',
      eventId: latestTurn.playerInputEventId ?? 1,
      turnId: latestTurn.id,
      policyVersionId: latestTurn.policyVersionId,
      stateIds: ['state-hidden-door'],
      visibility: 'owner_audit',
      decisionKind: 'hidden_dc',
      summary: 'Kept the DC hidden from the table.',
      outcomeEventId: latestTurn.gmResponseEventId
    });

    const result = await session.handleInput('/audit');

    expect(result.output).toContain('"decisionKind": "hidden_dc"');
    expect(result.output).toContain('"stateIds": [');
    expect(result.output).toContain(`"turnId": "${latestTurn.id}"`);
  });

  it('keeps legacy owner-audit events visible alongside structured explanations in /audit', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: (input) => promiseTry(() => `Narrated: ${input}`)
      }
    );

    await session.handleInput('Open the sealed door.');
    await session.handleInput('/policy set judgment.failForward strong');

    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    const turns = createTurnRepository(db);
    const explanations = createExplanationRepository(db);
    const latestTurn = turns.getLatestForSession(session.sessionId);

    if (!latestTurn) {
      throw new Error('Expected a recorded turn');
    }

    explanations.create({
      explanationRef: 'exp-hidden-dc',
      eventId: latestTurn.playerInputEventId ?? 1,
      turnId: latestTurn.id,
      policyVersionId: latestTurn.policyVersionId,
      stateIds: ['state-hidden-door'],
      visibility: 'owner_audit',
      decisionKind: 'hidden_dc',
      summary: 'Kept the DC hidden from the table.',
      outcomeEventId: latestTurn.gmResponseEventId
    });

    const result = await session.handleInput('/audit');

    expect(result.output).toContain('"decisionKind": "hidden_dc"');
    expect(result.output).toContain('"stateIds": [');
    expect(result.output).toContain('"kind": "policy_change"');
    expect(result.output).toContain('"changeKind": "version_created"');
  });

  it('keeps older hidden audit entries visible after more than 20 public events', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: (input) => promiseTry(() => `Narrated: ${input}`)
      }
    );
    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    const turns = createTurnRepository(db);
    const explanations = createExplanationRepository(db);
    const eventLog = createEventLog(db);

    await session.handleInput('Inspect the hidden chamber.');

    const latestTurn = turns.getLatestForSession(session.sessionId);

    if (!latestTurn) {
      throw new Error('Expected a recorded turn');
    }

    explanations.create({
      explanationRef: 'exp-older',
      eventId: latestTurn.playerInputEventId ?? 1,
      turnId: latestTurn.id,
      policyVersionId: latestTurn.policyVersionId,
      stateIds: ['state-hidden-door'],
      visibility: 'owner_audit',
      decisionKind: 'hidden_dc',
      summary: 'Kept the DC hidden from the table.',
      outcomeEventId: latestTurn.gmResponseEventId
    });

    for (let index = 1; index <= 21; index++) {
      eventLog.append(session.sessionId, 'public_noise', { index });
    }

    const result = await session.handleInput('/audit');

    expect(result.output).toContain('"decisionKind": "hidden_dc"');
    expect(result.output).toContain('"stateIds": [');
    expect(result.output).toContain(`"turnId": "${latestTurn.id}"`);
  });

  it('explains the latest turn against the captured policy version after activation moves on', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: () => Promise.resolve('ok')
      }
    );

    await session.handleInput('Inspect the archway.');
    await session.handleInput('/policy set judgment.failForward strong');
    await session.handleInput('/policy activate 2');

    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    const turns = createTurnRepository(db);
    const explanations = createExplanationRepository(db);
    const latestTurn = turns.getLatestForSession(session.sessionId);

    if (!latestTurn) {
      throw new Error('Expected a recorded turn');
    }

    explanations.create({
      explanationRef: 'exp-passive',
      eventId: latestTurn.playerInputEventId ?? 1,
      turnId: latestTurn.id,
      policyVersionId: latestTurn.policyVersionId,
      stateIds: ['state-passive-search'],
      visibility: 'owner_audit',
      decisionKind: 'passive_notice',
      summary: 'Used a passive threshold instead of asking for a roll.',
      outcomeEventId: latestTurn.gmResponseEventId
    });

    const result = await session.handleInput('/explain-turn latest');

    expect(result.output).toContain(`"policyVersionId": ${latestTurn.policyVersionId}`);
    expect(result.output).toContain('"currentActivePolicyVersion": 2');
    expect(result.output).toContain('"decisionKind": "passive_notice"');
    expect(result.output).toContain('"stateIds": [');
  });

  it('keeps public narrative influence explanations visible in /audit and /explain-turn', async () => {
    const dataDir = await createTempDir();
    const turnContextFile = path.join(dataDir, 'turn-context.json');
    let sessionId = '';
    let relationshipStateId = '';
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: async (_input, context) => {
          await fs.writeFile(
            turnContextFile,
            JSON.stringify({
              turnId: context.turnId,
              policyVersionId: context.policyVersionId
            }),
            'utf8'
          );

          const registry = createPersistentToolRegistry({
            campaignId: 'default-campaign',
            dataFile: path.join(dataDir, 'codex-dm.sqlite'),
            systemsRoot: path.join(process.cwd(), 'systems'),
            systemId: 'example-fantasy',
            systemVersion: '0.2.0',
            sessionId,
            turnContextFile
          });

          await registry.execute('register_narrative_ref', {
            refKind: 'npc',
            refId: 'seer',
            displayName: 'The Seer'
          });
          await registry.execute('register_narrative_ref', {
            refKind: 'npc',
            refId: 'oracle',
            displayName: 'The Oracle'
          });

          const relationship = (await registry.execute('upsert_relationship_state', {
            kind: 'trust',
            source: {
              kind: 'npc',
              id: 'seer'
            },
            target: {
              kind: 'npc',
              id: 'oracle'
            },
            summary: 'The seer trusts the oracle.'
          })) as {
            id: string;
          };
          relationshipStateId = relationship.id;

          await registry.execute('record_narrative_influence', {
            stateIds: [relationship.id],
            summary: 'The omen redirects the party toward the sanctum.'
          });

          return 'Narrative influence recorded';
        }
      }
    );
    sessionId = session.sessionId;

    await expect(session.handleInput('Follow the omen.')).resolves.toEqual({
      output: 'Narrative influence recorded'
    });

    const auditResult = await session.handleInput('/audit');
    expect(auditResult.output).toContain('"decisionKind": "narrative_influence"');
    expect(auditResult.output).toContain('"stateIds": [');
    expect(auditResult.output).toContain('"visibility": "owner_audit"');

    const explainResult = await session.handleInput('/explain-turn latest');
    expect(explainResult.output).toContain('"decisionKind": "narrative_influence"');
    expect(explainResult.output).toContain('"stateIds": [');
    expect(explainResult.output).toContain('"visibility": "owner_audit"');

    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    const turns = createTurnRepository(db);
    const explanations = createExplanationRepository(db);
    const latestTurn = turns.getLatestForSession(session.sessionId);

    if (!latestTurn) {
      throw new Error('Expected a recorded turn');
    }

    expect(explanations.listByTurn(latestTurn.id)).toEqual([
      expect.objectContaining({
        decisionKind: 'narrative_influence',
        stateIds: [relationshipStateId],
        visibility: 'owner_audit',
        outcomeEventId: latestTurn.gmResponseEventId
      })
    ]);
  });

  it('recovers pending narrative influence explanations after a restart when the turn already has a gm response event', async () => {
    const dataDir = await createTempDir();
    const dataFile = path.join(dataDir, 'codex-dm.sqlite');
    const db = createDatabase(dataFile);
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const sessions = createSessionRepository(db);
    const turns = createTurnRepository(db);
    const eventLog = createEventLog(db);
    const explanations = createExplanationRepository(db);
    const pendingNarrativeInfluences = createPendingNarrativeInfluenceRepository(db);

    campaigns.ensure({
      id: 'default-campaign',
      name: 'Local Campaign',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0',
      locale: 'en',
      activePolicyVersion: 1
    });
    await fs.mkdir(path.join(dataDir, 'campaigns', 'default-campaign', 'policy'), {
      recursive: true
    });
    await fs.writeFile(
      path.join(dataDir, 'campaigns', 'default-campaign', 'policy', 'policy.v1.yaml'),
      buildDefaultCampaignPolicyFileContents({
        locale: 'en',
        version: 1
      }),
      'utf8'
    );
    sessions.ensure({
      id: 'default-campaign-session',
      campaignId: 'default-campaign',
      title: 'Current Session'
    });

    const turn = turns.start({
      sessionId: 'default-campaign-session',
      policyVersionId: 1
    });

    const playerInputEventId = eventLog.append(
      'default-campaign-session',
      'player_input',
      { text: 'Follow the omen.' },
      'public',
      {
        turnId: turn.id,
        policyVersionId: turn.policyVersionId
      }
    );
    const gmResponseEventId = eventLog.append(
      'default-campaign-session',
      'gm_response',
      { text: 'The omen points onward.' },
      'public',
      {
        turnId: turn.id,
        policyVersionId: turn.policyVersionId
      }
    );

    turns.complete({
      id: turn.id,
      playerInputEventId,
      gmResponseEventId
    });

    pendingNarrativeInfluences.enqueue({
      explanationRef: 'exp-recovered',
      turnId: turn.id,
      policyVersionId: turn.policyVersionId,
      stateIds: ['state-1'],
      visibility: 'public',
      summary: 'The omen redirects the party.'
    });

    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: () => Promise.resolve('unused')
      }
    );

    const auditResult = await session.handleInput('/audit');
    expect(auditResult.output).toContain('"decisionKind": "narrative_influence"');
    expect(auditResult.output).toContain('"stateIds": [');
    expect(auditResult.output).toContain('"visibility": "owner_audit"');

    const explainResult = await session.handleInput('/explain-turn latest');
    expect(explainResult.output).toContain('"decisionKind": "narrative_influence"');
    expect(explainResult.output).toContain('"stateIds": [');
    expect(explainResult.output).toContain('"visibility": "owner_audit"');

    expect(explanations.listByTurn(turn.id)).toEqual([
      expect.objectContaining({
        decisionKind: 'narrative_influence',
        stateIds: ['state-1'],
        visibility: 'owner_audit',
        outcomeEventId: gmResponseEventId
      })
    ]);
  });

  it('returns the explicit empty explanation message when a turn has no explanations', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: () => Promise.resolve('ok')
      }
    );

    await session.handleInput('Look around carefully.');

    const result = await session.handleInput('/explain-turn latest');

    expect(result.output).toContain('"explanations": []');
    expect(result.output).toContain(
      '"message": "No hidden or policy-relevant decisions recorded for this turn."'
    );
  });

  it('does not allow /explain-turn to read another session by turn id', async () => {
    const dataDir = await createTempDir();
    const firstSession = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        campaignId: 'campaign-a',
        runNarration: () => Promise.resolve('A')
      }
    );
    const secondSession = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        campaignId: 'campaign-b',
        runNarration: () => Promise.resolve('B')
      }
    );

    await firstSession.handleInput('Scout ahead.');

    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    const turns = createTurnRepository(db);
    const foreignTurn = turns.getLatestForSession(firstSession.sessionId);

    if (!foreignTurn) {
      throw new Error('Expected a recorded turn');
    }

    await expect(secondSession.handleInput(`/explain-turn ${foreignTurn.id}`)).resolves.toEqual({
      output: 'Explain turn: no recorded turn found.'
    });
  });

  it('retains player input linkage when a recorded turn fails', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: () =>
          promiseTry(() => {
            throw new Error('Narration failed');
          })
      }
    );

    await expect(session.handleInput('Trigger a failure.')).rejects.toThrow('Narration failed');

    const db = createDatabase(path.join(dataDir, 'codex-dm.sqlite'));
    runMigrations(db);
    const turns = createTurnRepository(db);
    const latestTurn = turns.getLatestForSession(session.sessionId);

    if (!latestTurn) {
      throw new Error('Expected a recorded turn');
    }

    expect(latestTurn).toEqual(
      expect.objectContaining({
        status: 'failed',
        playerInputEventId: expect.any(Number),
        gmResponseEventId: null
      })
    );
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
        generateDraft: ({ theme, playMode }) =>
          promiseTry(() => ({
            slug: 'unused-a',
            title: `${theme}-${playMode}`,
            synopsis: 'unused'
          })),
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
        generateDraft: ({ theme, playMode }) =>
          promiseTry(() => ({
            slug: 'unused-b',
            title: `${theme}-${playMode}`,
            synopsis: 'unused'
          })),
        runNarration: (_input, context) =>
          promiseTry(() => {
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
          })
      }
    );

    await secondSession.handleInput('Begin campaign B.');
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

  it('uses the injected GM runtime when narration is not overridden directly', async () => {
    const dataDir = await createTempDir();
    const runTurn = vi.fn((_input: string, context: GmRunContext) =>
      promiseTry(() => {
        expect(context.contextPacket.recentDialogue).toEqual(['Player: Scout the bridge.']);
        return 'Codex runtime response';
      })
    );
    const runLifecycle = vi.fn(() => Promise.resolve('Lifecycle runtime response'));
    const createGmRuntime = vi.fn(() => ({ runTurn, runLifecycle }));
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
            actorSubject: { kind: 'character', id: 'pc-1' },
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
            actorSubject: { kind: 'character', id: 'pc-1' },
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
            actorSubject: { kind: 'character', id: actorCharacterId },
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

  it('persists cadence separately from scene and links mirrored progression events to the narrative turn', async () => {
    const dataDir = await createTempDir();
    let characterId = '';

    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: async (_input, context, helpers) => {
          expect(context.contextPacket.scene.locationId).toBe('camp');
          expect(context.contextPacket.cadence.activeEncounter).toBeNull();

          await helpers.registry.execute('start_combat', {
            encounterId: 'enc_1',
            counterKey: 'round',
            combatants: [
              {
                combatantId: characterId,
                displayName: 'Tamsin Vale',
                subject: { kind: 'character', id: characterId },
                sideKey: 'party'
              }
            ],
            initiativeOrder: [
              {
                combatantId: characterId,
                rank: 1,
                score: 14
              }
            ],
            activeCombatantId: characterId
          });
          await helpers.registry.execute('advance_time', {
            unit: 'minute',
            amount: 10
          });
          await helpers.registry.execute('start_rest', {
            restStateId: 'rest_1',
            restKindId: 'breather',
            subjects: [{ kind: 'character', id: characterId }]
          });

          return 'Cadence updated';
        }
      }
    );

    const importResult = await session.handleInput('/character import apprentice-scout');
    characterId = importResult.output.split(': ').at(-1) ?? '';
    expect(characterId).toBeTruthy();

    await expect(session.handleInput('Advance cadence.')).resolves.toEqual({
      output: 'Cadence updated'
    });

    const progressionEvents = session
      .listEvents(100)
      .filter((event) => event.kind === 'progression_committed');

    expect(progressionEvents).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          turnId: expect.any(String),
          policyVersionId: 1
        })
      ])
    );

    const restartedSession = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: (_input, context) =>
          promiseTry(() => {
            expect(context.contextPacket.scene.locationId).toBe('camp');
            expect(context.contextPacket.cadence).toMatchObject({
              activeEncounter: {
                encounterId: 'enc_1',
                activeTurnNumber: 1
              },
              activeRest: {
                restKindId: 'breather',
                status: 'in_progress'
              }
            });

            return 'Loaded cadence';
          })
      }
    );

    await expect(restartedSession.handleInput('What is active?')).resolves.toEqual({
      output: 'Loaded cadence'
    });
  });

  it('keeps /rules pack-scoped after compendium indexing is enabled', async () => {
    const dataDir = await createTempDir();
    const session = createLiveSession(
      {
        OPENAI_API_KEY: 'test-key',
        CODEX_DM_DATA_DIR: dataDir
      },
      {
        runNarration: () => Promise.resolve('unused')
      }
    );

    await expect(session.handleInput('/rules initiative')).resolves.toEqual({
      output: 'Rule: Initiative (initiative)'
    });

    expect(session.listEvents(20)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'rules_lookup',
          payload: expect.objectContaining({ query: 'initiative' })
        })
      ])
    );
  });
});
