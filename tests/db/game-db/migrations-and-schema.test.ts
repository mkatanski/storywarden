import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createDatabase, runMigrations } from '../../../src/db/database.js';
import { createCampaignRepository } from '../../../src/db/repositories/campaign-repository.js';
import { createPolicyVersionRepository } from '../../../src/db/repositories/policy-version-repository.js';

describe('game repositories', () => {
  it('backfills active policy versions when migrating an existing database', () => {
    const db = createDatabase(':memory:');
    const migrationsDir = new URL('../../../src/db/migrations/', import.meta.url);

    db.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name TEXT PRIMARY KEY
      )
    `);

    for (const file of [
      '0001_init.sql',
      '0002_session_scene_state.sql',
      '0003_campaign_modules_and_policy.sql',
      '0004_event_log_visibility.sql',
      '0005_character_runtime.sql'
    ]) {
      db.exec(fs.readFileSync(new URL(file, migrationsDir), 'utf8'));
      db.prepare('INSERT INTO schema_migrations (name) VALUES (?)').run(file);
    }

    db.prepare(
      `INSERT INTO campaigns (
         id,
         name,
         play_mode,
         system_module_id,
         system_module_version,
         locale,
         active_policy_version
       ) VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run('camp-1', 'Ashfall', 'solo', 'example-fantasy', '0.2.0', 'en', 4);

    runMigrations(db);

    const policyVersions = createPolicyVersionRepository(db);
    const appliedMigrations = db
      .prepare('SELECT name FROM schema_migrations ORDER BY name')
      .all() as Array<{ name: string }>;

    expect(policyVersions.listByCampaign('camp-1')).toEqual([
      expect.objectContaining({
        campaignId: 'camp-1',
        version: 4,
        status: 'active'
      })
    ]);

    expect(appliedMigrations.map((row) => row.name)).toEqual([
      '0001_init.sql',
      '0002_session_scene_state.sql',
      '0003_campaign_modules_and_policy.sql',
      '0004_event_log_visibility.sql',
      '0005_character_runtime.sql',
      '0006_policy_lifecycle_and_turns.sql',
      '0007_turn_explanations.sql',
      '0008_resource_effect_runtime.sql',
      '0009_progression_and_cadence.sql',
      '0010_cadence_integrity_guards.sql',
      '0011_narrative_state.sql',
      '0012_turn_explanation_state_ids.sql',
      '0013_pending_narrative_influences.sql',
      '0014_session_lifecycle.sql',
      '0015_rules_compendium_foundation.sql',
      '0016_character_derived_state.sql',
      '0017_runtime_subjects_owned_collections_and_entities.sql',
      '0018_owned_runtime_collections.sql',
      '0019_instantiated_encounter_entities.sql',
      '0020_cadence_combatant_subject_backfill.sql'
    ]);
  });

  it('migrates legacy character runtime state into subject-scoped tables', () => {
    const db = createDatabase(':memory:');
    const migrationsDir = new URL('../../../src/db/migrations/', import.meta.url);

    db.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name TEXT PRIMARY KEY
      )
    `);

    for (const file of fs
      .readdirSync(migrationsDir)
      .filter(
        (entry) =>
          entry.endsWith('.sql') &&
          entry < '0017_runtime_subjects_owned_collections_and_entities.sql'
      )
      .sort()) {
      db.exec(fs.readFileSync(new URL(file, migrationsDir), 'utf8'));
      db.prepare('INSERT INTO schema_migrations (name) VALUES (?)').run(file);
    }

    db.prepare(
      `INSERT INTO campaigns (
         id,
         name,
         play_mode,
         system_module_id,
         system_module_version,
         locale,
         active_policy_version
       ) VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run('camp-1', 'Ashfall', 'solo', 'example-fantasy', '0.2.0', 'en', 1);
    db.prepare(
      `INSERT INTO runtime_characters (
         id,
         campaign_id,
         system_module_id,
         system_module_version,
         kind,
         sheet_version,
         module_sheet_json,
         derived_cache_json
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run('pc_1', 'camp-1', 'example-fantasy', '0.2.0', 'player', 1, '{}', '{}');
    db.prepare(
      `INSERT INTO character_resource_states (
         character_id,
         resource_id,
         current_value,
         max_value,
         visibility
       ) VALUES (?, ?, ?, ?, ?)`
    ).run('pc_1', 'stamina', 4, 6, 'public');
    db.prepare(
      `INSERT INTO character_effect_states (
         id,
         character_id,
         effect_id,
         status,
         visibility,
         exclusive_slot_key,
         duration_json,
         state_json,
         applied_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      'fx_1',
      'pc_1',
      'watchful_focus',
      'active',
      'owner_audit',
      'focus',
      JSON.stringify({ kind: 'step_count', counter: 'round', remaining: 3 }),
      JSON.stringify({ stacks: 2 }),
      '2026-04-22T10:00:00.000Z'
    );

    runMigrations(db);

    expect(
      db
        .prepare(
          `SELECT
             subject_kind AS subjectKind,
             subject_id AS subjectId,
             resource_id AS resourceId,
             current_value AS currentValue,
             max_value AS maxValue,
             visibility
           FROM runtime_subject_resource_states`
        )
        .all()
    ).toEqual([
      {
        subjectKind: 'character',
        subjectId: 'pc_1',
        resourceId: 'stamina',
        currentValue: 4,
        maxValue: 6,
        visibility: 'public'
      }
    ]);

    expect(
      db
        .prepare(
          `SELECT
             id,
             subject_kind AS subjectKind,
             subject_id AS subjectId,
             effect_id AS effectId,
             status,
             visibility,
             exclusive_slot_key AS exclusiveSlotKey
           FROM runtime_subject_effect_states`
        )
        .all()
    ).toEqual([
      {
        id: 'fx_1',
        subjectKind: 'character',
        subjectId: 'pc_1',
        effectId: 'watchful_focus',
        status: 'active',
        visibility: 'owner_audit',
        exclusiveSlotKey: 'focus'
      }
    ]);
  });

  it('backfills encounter combatant subjects for already-migrated cadence tables', () => {
    const db = createDatabase(':memory:');
    const migrationsDir = new URL('../../../src/db/migrations/', import.meta.url);

    db.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name TEXT PRIMARY KEY
      )
    `);

    for (const file of [
      '0001_init.sql',
      '0002_session_scene_state.sql',
      '0003_campaign_modules_and_policy.sql',
      '0004_event_log_visibility.sql',
      '0005_character_runtime.sql',
      '0006_policy_lifecycle_and_turns.sql',
      '0007_turn_explanations.sql',
      '0008_resource_effect_runtime.sql',
      '0009_progression_and_cadence.sql',
      '0010_cadence_integrity_guards.sql',
      '0011_narrative_state.sql',
      '0012_turn_explanation_state_ids.sql',
      '0013_pending_narrative_influences.sql',
      '0014_session_lifecycle.sql',
      '0015_rules_compendium_foundation.sql',
      '0016_character_derived_state.sql',
      '0017_runtime_subjects_owned_collections_and_entities.sql',
      '0018_owned_runtime_collections.sql',
      '0019_instantiated_encounter_entities.sql'
    ]) {
      db.exec(fs.readFileSync(new URL(file, migrationsDir), 'utf8'));
      db.prepare('INSERT INTO schema_migrations (name) VALUES (?)').run(file);
    }

    db.prepare(
      `INSERT INTO campaigns (
         id,
         name,
         play_mode,
         system_module_id,
         system_module_version,
         locale,
         active_policy_version
       ) VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run('camp-1', 'Ashfall', 'solo', 'example-fantasy', '0.2.0', 'en', 1);

    db.prepare(
      `INSERT INTO sessions (
         id,
         campaign_id,
         title,
         recap
       ) VALUES (?, ?, ?, ?)`
    ).run('session-1', 'camp-1', 'Session 1', '');

    db.prepare(
      `INSERT INTO encounter_states (
         encounter_id,
         session_id,
         status,
         active_combatant_id,
         active_turn_number,
         initiative_order_version
       ) VALUES (?, ?, ?, ?, ?, ?)`
    ).run('enc_1', 'session-1', 'active', null, 1, 1);

    db.prepare(
      `INSERT INTO encounter_combatant_states (
         encounter_id,
         combatant_id,
         character_id,
         display_name,
         side_key,
       participation_status,
       initiative_rank,
       initiative_score,
       tie_breaker
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run('enc_1', 'npc_1', null, 'Bandit', 'foes', 'active', 1, 12, 0);

    db.prepare(
      `UPDATE encounter_states
       SET active_combatant_id = ?
       WHERE encounter_id = ?`
    ).run('npc_1', 'enc_1');

    expect(() => {
      runMigrations(db);
    }).not.toThrow();

    expect(
      db
        .prepare('SELECT name FROM schema_migrations WHERE name = ?')
        .get('0020_cadence_combatant_subject_backfill.sql')
    ).toBeTruthy();

    expect(
      db
        .prepare(
          `SELECT
             subject_kind AS subjectKind,
             subject_id AS subjectId,
             character_id AS characterId
           FROM encounter_combatant_states
           WHERE encounter_id = ? AND combatant_id = ?`
        )
        .get('enc_1', 'npc_1')
    ).toEqual({
      subjectKind: 'encounter_entity',
      subjectId: 'npc_1',
      characterId: null
    });

    expect(
      db
        .prepare(
          `SELECT
             active_combatant_id AS activeCombatantId
           FROM encounter_states
           WHERE encounter_id = ?`
        )
        .get('enc_1')
    ).toEqual({
      activeCombatantId: 'npc_1'
    });
  });

  it('creates narrative-state tables with the approved enum constraints', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);

    const tables = db
      .prepare(
        `SELECT name
         FROM sqlite_master
         WHERE type = 'table'
           AND name IN (
             'campaign_narrative_refs',
             'relationship_states',
             'narrative_consequences',
             'narrative_threads'
           )
         ORDER BY name`
      )
      .all() as Array<{ name: string }>;

    const relationshipSchema = db
      .prepare(
        `SELECT sql
         FROM sqlite_master
         WHERE type = 'table' AND name = 'relationship_states'`
      )
      .get() as { sql: string };
    const consequenceSchema = db
      .prepare(
        `SELECT sql
         FROM sqlite_master
         WHERE type = 'table' AND name = 'narrative_consequences'`
      )
      .get() as { sql: string };
    const threadSchema = db
      .prepare(
        `SELECT sql
         FROM sqlite_master
         WHERE type = 'table' AND name = 'narrative_threads'`
      )
      .get() as { sql: string };
    const explanationColumns = db.prepare(`PRAGMA table_info(turn_explanations)`).all() as Array<{
      name: string;
      notnull: number;
      dflt_value: string | null;
    }>;

    expect(tables.map((row) => row.name)).toEqual([
      'campaign_narrative_refs',
      'narrative_consequences',
      'narrative_threads',
      'relationship_states'
    ]);

    expect(relationshipSchema.sql).toContain(
      "CHECK (promotion IN ('none', 'gm_context', 'mechanical_candidate'))"
    );
    expect(relationshipSchema.sql).toContain(
      "CHECK (status IN ('active', 'retired', 'superseded'))"
    );
    expect(relationshipSchema.sql).not.toContain('source_ref_kind IN');
    expect(relationshipSchema.sql).not.toContain('target_ref_kind IN');
    expect(consequenceSchema.sql).toContain("CHECK (scope IN ('scene', 'session', 'campaign'))");
    expect(consequenceSchema.sql).toContain(
      "CHECK (status IN ('active', 'resolved', 'superseded', 'retired'))"
    );
    expect(consequenceSchema.sql).not.toContain('subject_ref_kind IN');
    expect(consequenceSchema.sql).not.toContain('target_ref_kind IN');
    expect(threadSchema.sql).toContain(
      "CHECK (status IN ('open', 'advanced', 'resolved', 'closed', 'superseded'))"
    );
    expect(threadSchema.sql).not.toContain('subject_ref_kind IN');
    expect(threadSchema.sql).not.toContain('target_ref_kind IN');
    expect(explanationColumns).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'state_ids_json',
          notnull: 1
        })
      ])
    );
  });

  it('rejects unpaired nullable narrative refs on consequences and threads', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo'
    });

    expect(() =>
      db
        .prepare(
          `INSERT INTO narrative_consequences (
           id,
           campaign_id,
           kind,
           subject_ref_kind,
           subject_ref_id,
           scope,
           summary,
           detail_json,
           visibility,
           promotion,
           status
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          'con_invalid',
          campaignId,
          'favor_owed',
          'organization',
          null,
          'campaign',
          'Invalid subject pairing',
          '{}',
          'public',
          'none',
          'active'
        )
    ).toThrow();

    expect(() =>
      db
        .prepare(
          `INSERT INTO narrative_threads (
           id,
           campaign_id,
           kind,
           title,
           target_ref_kind,
           target_ref_id,
           summary,
           visibility,
           promotion,
           status
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          'thr_invalid',
          campaignId,
          'unresolved_debt',
          'Invalid target pairing',
          'faction',
          null,
          'Invalid target pairing',
          'public',
          'none',
          'open'
        )
    ).toThrow();
  });
});
