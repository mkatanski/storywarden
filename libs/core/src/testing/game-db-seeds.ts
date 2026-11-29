import { randomUUID } from 'node:crypto';
import type { GameDb } from '../database/database';

/** The campaign row `seedCampaign` writes; every column has a default. */
type SeedCampaignInput = {
  id?: string;
  name?: string;
  playMode?: string;
  systemModuleId?: string;
  systemModuleVersion?: string;
  locale?: string;
  activePolicyVersion?: number;
};

/** The session row `seedSession` writes; it belongs to an existing campaign and starts open. */
type SeedSessionInput = {
  campaignId: string;
  id?: string;
  title?: string;
};

/** The encounter row `seedEncounter` writes; it belongs to an existing session, active by default. */
type SeedEncounterInput = {
  sessionId: string;
  id?: string;
  status?: 'active' | 'ended';
};

/**
 * Inserts a campaign row with plain SQL on the baseline schema and returns its id. It serves specs
 * that need a campaign only for a foreign key, in libraries that may not import
 * `@storywarden/campaigns`. Unlike the campaigns repository, it writes no policy version rows.
 */
export function seedCampaign(db: GameDb, input: SeedCampaignInput = {}): string {
  const id = input.id ?? randomUUID();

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
  ).run(
    id,
    input.name ?? 'Ashfall',
    input.playMode ?? 'solo',
    input.systemModuleId ?? 'example-fantasy',
    input.systemModuleVersion ?? '0.2.0',
    input.locale ?? 'en',
    input.activePolicyVersion ?? 1
  );

  return id;
}

/**
 * Inserts an open session row of `input.campaignId` with plain SQL and returns its id. The schema
 * allows one open session per campaign.
 */
export function seedSession(db: GameDb, input: SeedSessionInput): string {
  const id = input.id ?? randomUUID();

  db.prepare(
    `INSERT INTO sessions (id, campaign_id, title, status)
     VALUES (?, ?, ?, 'open')`
  ).run(id, input.campaignId, input.title ?? 'Session 1');

  return id;
}

/**
 * Inserts an encounter row of `input.sessionId`, without combatants, with plain SQL and returns
 * its id. It serves specs that need an encounter combat started, in libraries that may not import
 * `@storywarden/combat`.
 */
export function seedEncounter(db: GameDb, input: SeedEncounterInput): string {
  const id = input.id ?? randomUUID();

  db.prepare(
    `INSERT INTO encounter_states (encounter_id, session_id, status)
     VALUES (?, ?, ?)`
  ).run(id, input.sessionId, input.status ?? 'active');

  return id;
}
