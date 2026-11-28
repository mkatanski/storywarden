import { describe, it } from 'vitest';
import { expect, defined } from '@storywarden/shared/testing';
import type { SessionContext } from '@storywarden/shared/domain';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import { gameDatabaseOn, drizzleDatabaseOn } from '@storywarden/core/testing';
import { DrizzleEventLogRepository } from '@storywarden/audit/testing';
import { CharacterScope } from '@storywarden/characters';
import { SqliteCharacterRepository } from '@storywarden/characters/testing';
import { DrizzleCampaignRepository } from '../infrastructure/persistence/drizzle-campaign.repository';
import { DrizzleCheckpointRepository } from '../infrastructure/persistence/drizzle-checkpoint.repository';
import { DrizzleSessionRepository } from '../infrastructure/persistence/drizzle-session.repository';
import { CheckpointService } from './checkpoint.service';

const SESSION_ID = 'session-1';

/** A checkpoint service on an in-memory database with one campaign and its session. */
function createCheckpointFixture() {
  const db = createDatabase(':memory:');
  runMigrations(db);
  const database = gameDatabaseOn(db);
  const drizzle = drizzleDatabaseOn(db);
  const sessions = new DrizzleSessionRepository(drizzle);
  const eventLog = new DrizzleEventLogRepository(drizzle);
  const system = { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' };
  const campaignId = new DrizzleCampaignRepository(drizzle).create({
    name: 'Session runtime',
    playMode: 'solo',
    ...system
  });
  sessions.ensure({ id: SESSION_ID, campaignId, title: 'Session' });
  const service = new CheckpointService(
    sessions,
    new DrizzleCheckpointRepository(drizzle),
    eventLog,
    new CharacterScope(new SqliteCharacterRepository(database))
  );
  const session = (sessionId: string): SessionContext => ({ campaignId, system, sessionId });

  return { service, eventLog, session };
}

describe('CheckpointService', () => {
  it('saves a checkpoint for the session', () => {
    const { service, eventLog, session } = createCheckpointFixture();

    const checkpointId = service.save(session(SESSION_ID), 'camp');
    const latest = defined(eventLog.listRecent(SESSION_ID, 1).at(0), 'latest event');

    expect(checkpointId).toEqual(expect.any(String));
    expect(latest.kind).toBe('checkpoint_saved');
    expect(latest.payload).toEqual({ checkpointId, label: 'camp' });
  });

  it('refuses a checkpoint when the session row is missing', () => {
    const { service, session } = createCheckpointFixture();

    expect(() => service.save(session('missing-session'), 'camp')).toThrow(
      'Missing session: missing-session'
    );
  });
});
