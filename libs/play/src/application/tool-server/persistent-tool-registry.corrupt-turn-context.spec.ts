import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import { gameDatabaseOn } from '@storywarden/core/testing';
import {
  SqliteCampaignRepository,
  SqlitePolicyVersionRepository,
  SqliteSessionRepository
} from '@storywarden/campaigns/testing';
import { REPO_SYSTEMS_ROOT } from '@storywarden/game-systems/testing';
import { cleanupTempDirs, createTempDir } from '../../testing/persistent-tool-registry-fixture';
import { closeToolRegistries, openToolRegistry } from '../../testing/tool-registries';

afterEach(closeToolRegistries);
afterEach(cleanupTempDirs);

/**
 * The registry of a session of an `example-fantasy@0.2.0` campaign without characters, whose turn
 * context file holds no JSON.
 */
async function openRegistryWithCorruptTurnContext() {
  const dataDir = await createTempDir();
  const dataFile = path.join(dataDir, 'codex-dm.sqlite');
  const db = createDatabase(dataFile);
  runMigrations(db);
  const database = gameDatabaseOn(db);

  const campaignId = new SqliteCampaignRepository(database).create({
    name: 'Ashfall',
    playMode: 'solo',
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0',
    activePolicyVersion: 1
  });
  const sessionId = new SqliteSessionRepository(database).create({
    campaignId,
    title: 'Session 1'
  });

  new SqlitePolicyVersionRepository(database).upsert({
    campaignId,
    version: 1,
    status: 'active',
    activatedAt: '2026-04-19T10:00:00.000Z'
  });
  db.close();

  const turnContextFile = path.join(dataDir, 'turn-context.json');
  await fs.writeFile(turnContextFile, '{not json', 'utf8');

  return openToolRegistry({
    campaignId,
    dataFile,
    systemsRoot: REPO_SYSTEMS_ROOT,
    systemId: 'example-fantasy',
    systemVersion: '0.2.0',
    sessionId,
    turnContextFile
  });
}

describe('createPersistentToolRegistry with a corrupt turn context file', () => {
  it('runs the tools that ignore the turn, and reports their own errors', async () => {
    const registry = await openRegistryWithCorruptTurnContext();

    await expect(registry.execute('roll_dice', { notation: '1d20', seed: 7 })).resolves.toEqual(
      expect.objectContaining({ notation: '1d20' })
    );
    await expect(registry.execute('list_characters', {})).resolves.toEqual({ characters: [] });
    await expect(registry.execute('get_cadence_state', {})).resolves.toMatchObject({
      activeEncounter: null,
      activeTravel: null,
      activeRest: null
    });
    await expect(
      registry.execute('resolve_check', {
        profileId: 'nope',
        actorSubject: { kind: 'character', id: 'pc-1' },
        actor: { source: 'rolled', seed: 7 },
        target: { kind: 'dc', value: 12, visibility: 'public' }
      })
    ).rejects.toThrow('Resolution profile not found: nope');
    await expect(registry.execute('end_combat', { encounterId: 'nope' })).rejects.toThrow(
      'Active encounter not found: nope'
    );
    await expect(registry.execute('get_scene_state', {})).resolves.toMatchObject({
      locationId: 'camp'
    });
    await expect(registry.execute('update_scene_state', { title: 'Ruins' })).resolves.toMatchObject(
      { ok: true, scene: { title: 'Ruins' } }
    );
    await expect(registry.execute('save_checkpoint', { label: 'camp' })).resolves.toEqual({
      checkpointId: expect.any(String)
    });
    await expect(registry.execute('list_narrative_state', {})).resolves.toEqual({
      relationships: [],
      consequences: [],
      threads: []
    });
    await expect(
      registry.execute('promote_narrative_state', {
        stateType: 'relationship',
        stateId: 'nope',
        promotion: 'gm_context'
      })
    ).rejects.toThrow('Narrative relationship not found: nope');
  });

  it('reads the turn only when a mutation commits, and fails there', async () => {
    const registry = await openRegistryWithCorruptTurnContext();

    await expect(registry.execute('advance_time', { unit: 'minute', amount: 10 })).rejects.toThrow(
      SyntaxError
    );
    await expect(
      registry.execute('register_narrative_ref', {
        refKind: 'npc',
        refId: 'seer',
        displayName: 'The Seer'
      })
    ).rejects.toThrow(SyntaxError);
  });
});
