import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import { expect } from '../../support/expect.js';
import { createLiveSession } from '../../../src/app/bootstrap.js';
import { createDatabase, runMigrations } from '../../../src/db/database.js';
import { createCampaignRepository } from '../../../src/db/repositories/campaign-repository.js';
import { createEventLog } from '../../../src/memory/event-log.js';
import { promiseTry } from '../../../src/core/promise-try.js';
import { cleanupTempDirs, createTempDir } from './support.js';

afterEach(cleanupTempDirs);

describe('createLiveSession', () => {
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
