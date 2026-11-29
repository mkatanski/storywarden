import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import { drizzleDatabaseOn } from '@storywarden/core/testing';
import {
  DrizzleCampaignRepository,
  DrizzlePolicyVersionRepository,
  DrizzleSessionRepository
} from '@storywarden/campaigns/testing';
import { REPO_SYSTEMS_ROOT } from '@storywarden/game-systems/testing';
import { cleanupTempDirs, createTempDir } from './testing/session-fixture';
import { closeToolRegistries, openToolRegistry } from './testing/tool-registries';

afterEach(closeToolRegistries);
afterEach(cleanupTempDirs);

/**
 * The registry of a session of an `example-fantasy@0.2.0` campaign without characters, whose turn
 * context file holds no JSON, with the database file and the campaign it serves.
 */
async function openRegistryWithCorruptTurnContext() {
  const dataDir = await createTempDir();
  const dataFile = path.join(dataDir, 'codex-dm.sqlite');
  const db = createDatabase(dataFile);
  runMigrations(db);
  const drizzle = drizzleDatabaseOn(db);

  const campaignId = new DrizzleCampaignRepository(drizzle).create({
    name: 'Ashfall',
    playMode: 'solo',
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0',
    activePolicyVersion: 1
  });
  const sessionId = new DrizzleSessionRepository(drizzle).create({
    campaignId,
    title: 'Session 1'
  });

  new DrizzlePolicyVersionRepository(drizzle).upsert({
    campaignId,
    version: 1,
    status: 'active',
    activatedAt: '2026-04-19T10:00:00.000Z'
  });
  db.close();

  const turnContextFile = path.join(dataDir, 'turn-context.json');
  await fs.writeFile(turnContextFile, '{not json', 'utf8');

  const registry = await openToolRegistry({
    campaignId,
    dataFile,
    systemsRoot: REPO_SYSTEMS_ROOT,
    systemId: 'example-fantasy',
    systemVersion: '0.2.0',
    sessionId,
    turnContextFile
  });

  return { registry, dataFile, campaignId };
}

describe('SessionTools with a corrupt turn context file', () => {
  it('runs the tools that ignore the turn, and reports their own errors', async () => {
    const { registry } = await openRegistryWithCorruptTurnContext();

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
    await expect(registry.execute('update_scene_state', { title: ' ' })).rejects.toThrow(
      /^Input validation error: Invalid arguments for tool update_scene_state: /
    );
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
    // A refused application never reaches the append that reads the turn.
    await expect(
      registry.execute('apply_effect', {
        characterId: 'pc-1',
        effectId: 'watchful_focus',
        reasonCode: 'focus'
      })
    ).rejects.toThrow('Character not found: pc-1');
  });

  it('reads the turn only when a mutation commits, and fails there', async () => {
    const { registry, dataFile, campaignId } = await openRegistryWithCorruptTurnContext();
    // Seeded after the registry opened: its startup reconciliation would read the turn.
    const db = createDatabase(dataFile);
    db.prepare(
      `INSERT INTO runtime_characters (
         id, campaign_id, system_module_id, system_module_version, kind, sheet_version,
         module_sheet_json, derived_cache_json
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      'pc-1',
      campaignId,
      'example-fantasy',
      '0.2.0',
      'player',
      1,
      '{}',
      JSON.stringify({ checks: { stealth: { total: 5 } } })
    );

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
    // A check that resolves logs its result in the turn, so it fails at the append and writes nothing.
    await expect(
      registry.execute('resolve_check', {
        profileId: 'stealth',
        actorSubject: { kind: 'character', id: 'pc-1' },
        actor: { source: 'rolled', seed: 7 },
        target: { kind: 'dc', value: 12, visibility: 'public' }
      })
    ).rejects.toThrow(SyntaxError);
    expect(
      db.prepare(`SELECT COUNT(*) AS count FROM event_log WHERE kind = 'resolution_resolved'`).get()
    ).toEqual({ count: 0 });
    // A rules lookup logs itself in the turn as well, so it fails at its append and logs nothing.
    await expect(registry.execute('lookup_rules', { query: 'initiative' })).rejects.toThrow(
      SyntaxError
    );
    expect(
      db.prepare(`SELECT COUNT(*) AS count FROM event_log WHERE kind = 'rules_lookup'`).get()
    ).toEqual({ count: 0 });
    // A scene update logs the new scene in the turn, so it fails at the append, after saving the
    // scene, and the transaction rolls the saved scene back.
    await expect(registry.execute('update_scene_state', { title: 'Ruins' })).rejects.toThrow(
      SyntaxError
    );
    expect(db.prepare(`SELECT COUNT(*) AS count FROM session_scene_state`).get()).toEqual({
      count: 0
    });
    expect(
      db.prepare(`SELECT COUNT(*) AS count FROM event_log WHERE kind = 'scene_updated'`).get()
    ).toEqual({ count: 0 });
    // A checkpoint logs itself in the turn, so it fails at the append, and the transaction rolls
    // the saved checkpoint back.
    await expect(registry.execute('save_checkpoint', { label: 'camp' })).rejects.toThrow(
      SyntaxError
    );
    expect(db.prepare(`SELECT COUNT(*) AS count FROM checkpoints`).get()).toEqual({ count: 0 });
    expect(
      db.prepare(`SELECT COUNT(*) AS count FROM event_log WHERE kind = 'checkpoint_saved'`).get()
    ).toEqual({ count: 0 });
    // An effect that applies logs it in the turn, so it fails at the append and writes nothing.
    await expect(
      registry.execute('apply_effect', {
        characterId: 'pc-1',
        effectId: 'watchful_focus',
        reasonCode: 'focus'
      })
    ).rejects.toThrow(SyntaxError);
    expect(
      db
        .prepare(`SELECT COUNT(*) AS count FROM event_log WHERE kind = 'effect_state_changed'`)
        .get()
    ).toEqual({ count: 0 });
    expect(db.prepare(`SELECT COUNT(*) AS count FROM runtime_subject_effect_states`).get()).toEqual(
      { count: 0 }
    );
    db.close();
  });
});
