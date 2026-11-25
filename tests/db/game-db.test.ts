import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createDatabase, runMigrations } from '../../src/db/database.js';
import { createCampaignRepository } from '../../src/db/repositories/campaign-repository.js';
import { createCharacterRepository } from '../../src/db/repositories/character-repository.js';
import { createPolicyVersionRepository } from '../../src/db/repositories/policy-version-repository.js';
import { createPendingNarrativeInfluenceRepository } from '../../src/db/repositories/pending-narrative-influence-repository.js';
import { createSessionRepository } from '../../src/db/repositories/session-repository.js';
import { createTurnRepository } from '../../src/db/repositories/turn-repository.js';
import { createEventLog } from '../../src/memory/event-log.js';

describe('game repositories', () => {
  it('stores system module pinning and locale on campaigns', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const campaigns = createCampaignRepository(db);
    const policyVersions = createPolicyVersionRepository(db);

    campaigns.ensure({
      id: 'camp-1',
      name: 'Local Campaign',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0',
      locale: 'pl',
      activePolicyVersion: 1
    });

    expect(campaigns.get('camp-1')).toEqual(
      expect.objectContaining({
        systemModuleId: 'example-fantasy',
        systemModuleVersion: '0.2.0',
        locale: 'pl',
        activePolicyVersion: 1
      })
    );

    expect(policyVersions.listByCampaign('camp-1')).toEqual([
      expect.objectContaining({
        campaignId: 'camp-1',
        version: 1,
        status: 'active'
      })
    ]);
  });

  it('stores policy version metadata and turn-linked event ids', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const sessions = createSessionRepository(db);
    const eventLog = createEventLog(db);
    const policyVersions = createPolicyVersionRepository(db);
    const turns = createTurnRepository(db);

    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo',
      activePolicyVersion: 1
    });

    const sessionId = sessions.create({
      campaignId,
      title: 'Session 1'
    });

    policyVersions.upsert({
      campaignId,
      version: 1,
      status: 'active',
      activatedAt: '2026-04-19T10:00:00.000Z'
    });

    const turn = turns.start({
      sessionId,
      policyVersionId: 1
    });

    const playerInputEventId = eventLog.append(
      sessionId,
      'player_input',
      { text: 'I push the door open.' },
      'public',
      { turnId: turn.id, policyVersionId: 1 }
    );

    const gmResponseEventId = eventLog.append(
      sessionId,
      'gm_response',
      { text: 'The swollen wood gives way.' },
      'public',
      { turnId: turn.id }
    );

    turns.complete({
      id: turn.id,
      playerInputEventId,
      gmResponseEventId
    });

    expect(() => {
      campaigns.setActivePolicy({
        id: campaignId,
        activePolicyVersion: 2,
        locale: 'pl'
      });
    }).toThrow(/policy version/i);

    policyVersions.upsert({
      campaignId,
      version: 2,
      status: 'draft'
    });

    campaigns.setActivePolicy({
      id: campaignId,
      activePolicyVersion: 2,
      locale: 'pl'
    });

    expect(policyVersions.listByCampaign(campaignId)).toEqual([
      expect.objectContaining({
        campaignId,
        version: 1,
        status: 'superseded'
      }),
      expect.objectContaining({
        campaignId,
        version: 2,
        status: 'active'
      })
    ]);

    expect(turns.get(turn.id)).toEqual(
      expect.objectContaining({
        id: turn.id,
        sessionId,
        sequence: 1,
        policyVersionId: 1,
        status: 'completed',
        playerInputEventId,
        gmResponseEventId
      })
    );

    expect(eventLog.listRecent(sessionId, 10)).toEqual([
      expect.objectContaining({
        eventId: gmResponseEventId,
        turnId: turn.id,
        policyVersionId: 1
      }),
      expect.objectContaining({
        eventId: playerInputEventId,
        turnId: turn.id,
        policyVersionId: 1
      })
    ]);

    expect(campaigns.get(campaignId)).toEqual(
      expect.objectContaining({
        activePolicyVersion: 2,
        locale: 'pl'
      })
    );
  });

  it('persists pending narrative influences durably until finalization', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const sessions = createSessionRepository(db);
    const turns = createTurnRepository(db);
    const events = createEventLog(db);
    const pendingNarrativeInfluences = createPendingNarrativeInfluenceRepository(db);

    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo',
      activePolicyVersion: 1
    });
    const sessionId = sessions.create({
      campaignId,
      title: 'Session 1'
    });
    const turn = turns.start({
      sessionId,
      policyVersionId: 1
    });

    const playerInputEventId = events.append(
      sessionId,
      'player_input',
      { text: 'I ask about the omen.' },
      'public',
      { turnId: turn.id, policyVersionId: 1 }
    );
    const outcomeEventId = events.append(
      sessionId,
      'gm_response',
      { text: 'The omen redirects the party.' },
      'public',
      { turnId: turn.id, policyVersionId: 1 }
    );

    turns.complete({
      id: turn.id,
      playerInputEventId,
      gmResponseEventId: outcomeEventId
    });

    pendingNarrativeInfluences.enqueue({
      explanationRef: 'exp-1',
      turnId: turn.id,
      policyVersionId: 1,
      stateIds: ['state-1'],
      visibility: 'public',
      summary: 'The omen redirects the party.'
    });

    expect(createPendingNarrativeInfluenceRepository(db).listByTurn(turn.id)).toEqual([
      expect.objectContaining({
        explanationRef: 'exp-1',
        turnId: turn.id,
        policyVersionId: 1,
        stateIds: ['state-1'],
        visibility: 'public',
        decisionKind: 'narrative_influence',
        summary: 'The omen redirects the party.'
      })
    ]);

    expect(
      createPendingNarrativeInfluenceRepository(db).listFinalizableBySession(sessionId)
    ).toEqual([
      expect.objectContaining({
        explanationRef: 'exp-1',
        turnId: turn.id,
        policyVersionId: 1,
        stateIds: ['state-1'],
        visibility: 'public',
        decisionKind: 'narrative_influence',
        summary: 'The omen redirects the party.',
        outcomeEventId
      })
    ]);

    expect(createPendingNarrativeInfluenceRepository(db).deleteByTurn(turn.id)).toEqual(
      expect.objectContaining({
        changes: 1
      })
    );
    expect(createPendingNarrativeInfluenceRepository(db).listByTurn(turn.id)).toEqual([]);
  });

  it('rejects starting turns on draft or superseded policy versions', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const sessions = createSessionRepository(db);
    const policyVersions = createPolicyVersionRepository(db);
    const turns = createTurnRepository(db);

    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo',
      activePolicyVersion: 1
    });

    const sessionId = sessions.create({
      campaignId,
      title: 'Session 1'
    });

    policyVersions.upsert({
      campaignId,
      version: 2,
      status: 'draft'
    });

    expect(() =>
      turns.start({
        sessionId,
        policyVersionId: 2
      })
    ).toThrow(/active policy version/i);

    policyVersions.activate({
      campaignId,
      version: 2,
      activatedAt: '2026-04-19T12:00:00.000Z'
    });

    expect(() =>
      turns.start({
        sessionId,
        policyVersionId: 1
      })
    ).toThrow(/active policy version/i);

    expect(
      turns.start({
        sessionId,
        policyVersionId: 2
      })
    ).toEqual(
      expect.objectContaining({
        sessionId,
        sequence: 1,
        policyVersionId: 2,
        status: 'in_progress'
      })
    );
  });

  it('keeps campaign and lifecycle activation in sync across activation paths', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const policyVersions = createPolicyVersionRepository(db);

    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo',
      activePolicyVersion: 1
    });

    policyVersions.upsert({
      campaignId,
      version: 2,
      status: 'draft'
    });

    campaigns.setActivePolicy({
      id: campaignId,
      activePolicyVersion: 2,
      locale: 'pl'
    });

    expect(campaigns.get(campaignId)).toEqual(
      expect.objectContaining({
        activePolicyVersion: 2,
        locale: 'pl'
      })
    );
    expect(policyVersions.listByCampaign(campaignId)).toEqual([
      expect.objectContaining({
        version: 1,
        status: 'superseded'
      }),
      expect.objectContaining({
        version: 2,
        status: 'active'
      })
    ]);

    policyVersions.upsert({
      campaignId,
      version: 3,
      status: 'draft'
    });

    policyVersions.activate({
      campaignId,
      version: 3,
      activatedAt: '2026-04-19T12:00:00.000Z'
    });

    expect(campaigns.get(campaignId)).toEqual(
      expect.objectContaining({
        activePolicyVersion: 3
      })
    );
    expect(policyVersions.listByCampaign(campaignId)).toEqual([
      expect.objectContaining({
        version: 1,
        status: 'superseded'
      }),
      expect.objectContaining({
        version: 2,
        status: 'superseded'
      }),
      expect.objectContaining({
        version: 3,
        status: 'active',
        activatedAt: '2026-04-19T12:00:00.000Z'
      })
    ]);

    expect(() => {
      policyVersions.upsert({
        campaignId,
        version: 3,
        status: 'draft'
      });
    }).toThrow(/active policy version/i);
  });

  it('keeps a single active policy version and rejects missing activation targets', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const policyVersions = createPolicyVersionRepository(db);

    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo',
      activePolicyVersion: 1
    });

    policyVersions.upsert({
      campaignId,
      version: 1,
      status: 'active',
      activatedAt: '2026-04-19T10:00:00.000Z'
    });

    policyVersions.upsert({
      campaignId,
      version: 2,
      status: 'active',
      activatedAt: '2026-04-19T11:00:00.000Z'
    });

    expect(policyVersions.listByCampaign(campaignId)).toEqual([
      expect.objectContaining({
        version: 1,
        status: 'superseded'
      }),
      expect.objectContaining({
        version: 2,
        status: 'active'
      })
    ]);

    expect(() => {
      policyVersions.activate({
        campaignId,
        version: 3,
        activatedAt: '2026-04-19T12:00:00.000Z'
      });
    }).toThrow(/policy version/i);
  });

  it('rejects active policy updates for missing campaigns or missing lifecycle rows', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const policyVersions = createPolicyVersionRepository(db);

    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo',
      activePolicyVersion: 1
    });

    expect(() => {
      campaigns.setActivePolicy({
        id: 'missing-campaign',
        activePolicyVersion: 1,
        locale: 'pl'
      });
    }).toThrow(/campaign/i);

    expect(() => {
      campaigns.setActivePolicy({
        id: campaignId,
        activePolicyVersion: 2,
        locale: 'pl'
      });
    }).toThrow(/policy version/i);

    policyVersions.upsert({
      campaignId,
      version: 2,
      status: 'draft'
    });

    campaigns.setActivePolicy({
      id: campaignId,
      activePolicyVersion: 2,
      locale: 'pl'
    });

    expect(campaigns.get(campaignId)).toEqual(
      expect.objectContaining({
        activePolicyVersion: 2,
        locale: 'pl'
      })
    );
  });

  it('lists campaigns and enforces one open session per campaign', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const sessions = createSessionRepository(db);

    const ashfallId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0',
      activePolicyVersion: 1
    });
    const tidewatchId = campaigns.create({
      name: 'Tidewatch',
      playMode: 'mixed',
      systemModuleId: 'reference-adventure',
      systemModuleVersion: '0.1.0',
      activePolicyVersion: 1
    });

    db.prepare('UPDATE campaigns SET created_at = ? WHERE id = ?').run(
      '2026-04-19 08:00:00',
      ashfallId
    );
    db.prepare('UPDATE campaigns SET created_at = ? WHERE id = ?').run(
      '2026-04-19 09:00:00',
      tidewatchId
    );

    const openAshfallSessionId = sessions.create({
      campaignId: ashfallId,
      title: 'Session 1'
    });

    expect(sessions.get(openAshfallSessionId)).toEqual(
      expect.objectContaining({
        id: openAshfallSessionId,
        campaignId: ashfallId,
        title: 'Session 1',
        status: 'open',
        closedAt: null
      })
    );

    expect(() =>
      sessions.create({
        campaignId: ashfallId,
        title: 'Session 2'
      })
    ).toThrow(/open session/i);

    sessions.close(openAshfallSessionId);

    const secondAshfallSessionId = sessions.create({
      campaignId: ashfallId,
      title: 'Session 2'
    });
    sessions.create({
      campaignId: tidewatchId,
      title: 'Session 1'
    });

    expect(campaigns.list()).toEqual([
      expect.objectContaining({
        id: tidewatchId,
        name: 'Tidewatch',
        playMode: 'mixed',
        systemModuleId: 'reference-adventure',
        systemModuleVersion: '0.1.0'
      }),
      expect.objectContaining({
        id: ashfallId,
        name: 'Ashfall',
        playMode: 'solo',
        systemModuleId: 'example-fantasy',
        systemModuleVersion: '0.2.0'
      })
    ]);

    expect(sessions.getLatestOpenByCampaign(ashfallId)).toEqual(
      expect.objectContaining({
        id: secondAshfallSessionId,
        title: 'Session 2',
        status: 'open'
      })
    );
    expect(sessions.listByCampaign(ashfallId).map((session) => session.status)).toEqual([
      'open',
      'closed'
    ]);
  });

  it('backfills active policy versions when migrating an existing database', () => {
    const db = createDatabase(':memory:');
    const migrationsDir = new URL('../../src/db/migrations/', import.meta.url);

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
    const migrationsDir = new URL('../../src/db/migrations/', import.meta.url);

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
    const migrationsDir = new URL('../../src/db/migrations/', import.meta.url);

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

  it('validates turn and event linkage before persisting', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const sessions = createSessionRepository(db);
    const eventLog = createEventLog(db);
    const policyVersions = createPolicyVersionRepository(db);
    const turns = createTurnRepository(db);

    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo',
      activePolicyVersion: 1
    });

    const sessionId = sessions.create({
      campaignId,
      title: 'Session 1'
    });

    policyVersions.upsert({
      campaignId,
      version: 1,
      status: 'active',
      activatedAt: '2026-04-19T10:00:00.000Z'
    });

    expect(() =>
      turns.start({
        sessionId,
        policyVersionId: 2
      })
    ).toThrow(/policy version/i);

    const turn = turns.start({
      sessionId,
      policyVersionId: 1
    });

    expect(() =>
      eventLog.append(sessionId, 'gm_response', { text: 'Missing turn' }, 'public', {
        turnId: 'missing-turn'
      })
    ).toThrow(/turn/i);

    expect(() =>
      eventLog.append(sessionId, 'gm_response', { text: 'Policy mismatch' }, 'public', {
        turnId: turn.id,
        policyVersionId: 2
      })
    ).toThrow(/policy version/i);

    expect(() =>
      eventLog.append(sessionId, 'gm_response', { text: 'Standalone policy metadata' }, 'public', {
        policyVersionId: 1
      })
    ).toThrow(/turn/i);

    const playerInputEventId = eventLog.append(
      sessionId,
      'player_input',
      { text: 'I push the door open.' },
      'public',
      { turnId: turn.id, policyVersionId: 1 }
    );

    const unlinkedEventId = eventLog.append(sessionId, 'gm_response', {
      text: 'Not linked to the turn.'
    });

    expect(() => {
      turns.complete({
        id: turn.id,
        playerInputEventId,
        gmResponseEventId: 9999
      });
    }).toThrow(/event/i);

    expect(() => {
      turns.complete({
        id: turn.id,
        playerInputEventId,
        gmResponseEventId: unlinkedEventId
      });
    }).toThrow(/turn/i);

    const gmResponseLinkedEventId = eventLog.append(
      sessionId,
      'gm_response',
      { text: 'Linked but wrong policy' },
      'public',
      { turnId: turn.id, policyVersionId: 1 }
    );

    turns.complete({
      id: turn.id,
      playerInputEventId,
      gmResponseEventId: gmResponseLinkedEventId
    });

    expect(turns.get(turn.id)).toEqual(
      expect.objectContaining({
        status: 'completed'
      })
    );

    expect(() => {
      turns.fail(turn.id);
    }).toThrow(/in_progress/i);
    expect(() => {
      turns.complete({
        id: turn.id,
        playerInputEventId,
        gmResponseEventId: gmResponseLinkedEventId
      });
    }).toThrow(/in_progress/i);

    const secondTurn = turns.start({
      sessionId,
      policyVersionId: 1
    });

    turns.fail(secondTurn.id);

    expect(turns.get(secondTurn.id)).toEqual(
      expect.objectContaining({
        status: 'failed'
      })
    );

    expect(() => {
      turns.complete({
        id: secondTurn.id,
        playerInputEventId,
        gmResponseEventId: gmResponseLinkedEventId
      });
    }).toThrow(/in_progress/i);
    expect(() => {
      turns.fail(secondTurn.id);
    }).toThrow(/in_progress/i);
  });

  it('stores runtime characters with module-owned sheets and derived cache', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const sessions = createSessionRepository(db);
    const characters = createCharacterRepository(db);

    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo'
    });

    const sessionId = sessions.create({
      campaignId,
      title: 'Session 1'
    });

    characters.upsert({
      id: 'pc_1',
      campaignId,
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0',
      kind: 'player',
      sheetVersion: 1,
      sourceLibraryId: 'example-fantasy/apprentice-scout',
      moduleSheet: {
        identity: { name: 'Nim', archetype: 'Scout' },
        narrative: { origin: 'Road warden camp' },
        mechanics: { core: { focus: 'awareness' } },
        resources: { stamina: { current: 6, max: 6 } }
      },
      derivedCache: {
        displayName: 'Nim',
        summary: ['Scout', 'Road warden camp']
      }
    });

    expect(campaigns.get(campaignId)?.name).toBe('Ashfall');
    expect(sessions.get(sessionId)?.campaignId).toBe(campaignId);
    expect(campaigns.get('missing')).toBeNull();
    expect(sessions.get('missing')).toBeNull();
    expect(characters.get('pc_1')).toEqual(
      expect.objectContaining({
        id: 'pc_1',
        campaignId,
        systemModuleId: 'example-fantasy',
        systemModuleVersion: '0.2.0',
        kind: 'player',
        sheetVersion: 1,
        sourceLibraryId: 'example-fantasy/apprentice-scout',
        moduleSheet: {
          identity: { name: 'Nim', archetype: 'Scout' },
          narrative: { origin: 'Road warden camp' },
          mechanics: { core: { focus: 'awareness' } },
          resources: { stamina: { current: 6, max: 6 } }
        },
        derivedCache: {
          displayName: 'Nim',
          summary: ['Scout', 'Road warden camp']
        }
      })
    );
    expect(characters.listByCampaign(campaignId)).toEqual([{ id: 'pc_1' }]);
    expect(characters.listSummaries(campaignId)).toEqual([
      {
        id: 'pc_1',
        kind: 'player',
        displayName: 'Nim',
        summary: ['Scout', 'Road warden camp'],
        sourceLibraryId: 'example-fantasy/apprentice-scout'
      }
    ]);
  });

  it('keeps legacy characters visible through the runtime summary path', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const characters = createCharacterRepository(db);

    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo'
    });

    db.prepare(
      `
        INSERT INTO characters (id, campaign_id, name, level, hp_current, hp_max)
        VALUES (?, ?, ?, ?, ?, ?)
      `
    ).run('legacy_pc_1', campaignId, 'Nim', 1, 10, 10);

    expect(characters.listSummaries(campaignId)).toEqual([
      {
        id: 'legacy_pc_1',
        kind: 'legacy',
        displayName: 'Nim',
        summary: ['Level 1', 'HP 10/10']
      }
    ]);
  });

  it('returns runtime and legacy characters together in mixed campaigns', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const characters = createCharacterRepository(db);

    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo'
    });

    characters.upsert({
      id: 'pc_runtime',
      campaignId,
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0',
      kind: 'player',
      sheetVersion: 1,
      moduleSheet: {
        identity: { name: 'Nim', archetype: 'Scout' },
        narrative: { origin: 'Road warden camp' },
        mechanics: { core: { focus: 'awareness' } },
        resources: { stamina: { current: 6, max: 6 } }
      },
      derivedCache: {
        displayName: 'Nim',
        summary: ['Scout']
      }
    });

    db.prepare(
      `
        INSERT INTO characters (id, campaign_id, name, level, hp_current, hp_max)
        VALUES (?, ?, ?, ?, ?, ?)
      `
    ).run('pc_legacy', campaignId, 'Mira', 2, 8, 12);

    expect(characters.listByCampaign(campaignId)).toEqual([
      { id: 'pc_runtime' },
      { id: 'pc_legacy' }
    ]);

    expect(characters.listSummaries(campaignId)).toEqual([
      {
        id: 'pc_runtime',
        kind: 'player',
        displayName: 'Nim',
        summary: ['Scout'],
        sourceLibraryId: undefined
      },
      {
        id: 'pc_legacy',
        kind: 'legacy',
        displayName: 'Mira',
        summary: ['Level 2', 'HP 8/12']
      }
    ]);
  });

  it('prefers runtime characters over legacy duplicates', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const characters = createCharacterRepository(db);

    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo'
    });

    characters.upsert({
      id: 'pc_1',
      campaignId,
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0',
      kind: 'player',
      sheetVersion: 1,
      moduleSheet: {
        identity: { name: 'Nim', archetype: 'Scout' },
        narrative: { origin: 'Road warden camp' },
        mechanics: { core: { focus: 'awareness' } },
        resources: { stamina: { current: 6, max: 6 } }
      },
      derivedCache: {
        displayName: 'Nim',
        summary: ['Scout']
      }
    });

    db.prepare(
      `
        INSERT INTO characters (id, campaign_id, name, level, hp_current, hp_max)
        VALUES (?, ?, ?, ?, ?, ?)
      `
    ).run('pc_1', campaignId, 'Old Nim', 1, 10, 10);

    expect(characters.listByCampaign(campaignId)).toEqual([{ id: 'pc_1' }]);
    expect(characters.listSummaries(campaignId)).toEqual([
      {
        id: 'pc_1',
        kind: 'player',
        displayName: 'Nim',
        summary: ['Scout'],
        sourceLibraryId: undefined
      }
    ]);
  });

  it('rejects orphan sessions and characters', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);

    const sessions = createSessionRepository(db);
    const characters = createCharacterRepository(db);

    expect(() =>
      sessions.create({
        campaignId: 'missing_campaign',
        title: 'Session 1'
      })
    ).toThrow();

    expect(() => {
      characters.upsert({
        id: 'pc_orphan',
        campaignId: 'missing_campaign',
        systemModuleId: 'example-fantasy',
        systemModuleVersion: '0.2.0',
        kind: 'player',
        sheetVersion: 1,
        moduleSheet: {
          identity: { name: 'Nim', archetype: 'Scout' },
          narrative: { origin: 'Road warden camp' },
          mechanics: { core: { focus: 'awareness' } },
          resources: { stamina: { current: 6, max: 6 } }
        }
      });
    }).toThrow();
  });
});
