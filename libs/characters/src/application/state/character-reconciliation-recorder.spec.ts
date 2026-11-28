import { describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import {
  seedCampaign,
  seedSession,
  gameDatabaseOn,
  drizzleDatabaseOn
} from '@storywarden/core/testing';
import { DrizzleEventLogRepository, DrizzleTurnRepository } from '@storywarden/audit/testing';
import { CharacterReconciliationRecorder } from './character-reconciliation-recorder';
import { SqliteRuntimeSubjectResourceRepository } from '../../infrastructure/persistence/sqlite-runtime-subject-resource.repository';
import type { CharacterStateReconciliation } from './character-state-projection.service';
import { charactersCampaign, charactersSession } from '../../testing/characters-contexts';

const unchanged: CharacterStateReconciliation = {
  trigger: 'startup',
  initializedResources: [],
  clampedResources: [],
  maxValueChangedResources: [],
  visibilityChangedResources: []
};

/**
 * A session, without a turn, with resources `stamina` (public) and `focus` (owner audit) on
 * character `pc_1`.
 */
function seedRecorder() {
  const db = createDatabase(':memory:');
  runMigrations(db);

  const campaignId = seedCampaign(db, {
    name: 'Ashfall',
    playMode: 'solo',
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0'
  });
  const sessionId = seedSession(db, { campaignId, title: 'Session 1' });
  const database = gameDatabaseOn(db);
  const drizzle = drizzleDatabaseOn(db);
  const turns = new DrizzleTurnRepository(drizzle);
  const eventLog = new DrizzleEventLogRepository(drizzle);
  const resources = new SqliteRuntimeSubjectResourceRepository(database);
  const subject = { kind: 'character', id: 'pc_1' } as const;

  resources.upsert({
    subject,
    resourceId: 'stamina',
    currentValue: 2,
    maxValue: 6,
    visibility: 'public'
  });
  resources.upsert({
    subject,
    resourceId: 'focus',
    currentValue: 1,
    maxValue: 3,
    visibility: 'owner_audit'
  });

  const recorder = new CharacterReconciliationRecorder(eventLog, resources);
  const session = charactersSession(charactersCampaign(campaignId), sessionId);

  return { recorder, eventLog, session, sessionId, turns };
}

describe('CharacterReconciliationRecorder', () => {
  it('keeps reconciliation events restrictive when the payload includes prior hidden visibility', () => {
    const { recorder, eventLog, session, sessionId } = seedRecorder();
    const visibilityChangedResources = [
      {
        resourceId: 'stamina',
        fromVisibility: 'gm_hidden' as const,
        toVisibility: 'public' as const
      }
    ];

    recorder.record(session, {
      characterId: 'pc_1',
      reconciliation: { ...unchanged, visibilityChangedResources }
    });

    expect(eventLog.listRecent(sessionId, 1)).toEqual([
      expect.objectContaining({
        kind: 'character_state_reconciled',
        visibility: 'gm_hidden',
        payload: expect.objectContaining({ visibilityChangedResources })
      })
    ]);
  });

  it('takes the most restrictive visibility of the resources it touched', () => {
    const { recorder, eventLog, session, sessionId } = seedRecorder();

    recorder.record(session, {
      characterId: 'pc_1',
      reconciliation: { ...unchanged, initializedResources: ['stamina', 'focus'] }
    });

    expect(eventLog.listRecent(sessionId, 1)).toEqual([
      expect.objectContaining({
        kind: 'character_state_reconciled',
        visibility: 'owner_audit',
        payload: { characterId: 'pc_1', ...unchanged, initializedResources: ['stamina', 'focus'] }
      })
    ]);
  });

  it('records the turn of the session it records into, not one it was built with', () => {
    const { recorder, eventLog, session, sessionId, turns } = seedRecorder();
    const turn = turns.start({ sessionId, policyVersionId: 1 });

    recorder.record(
      { ...session, turn: { turnId: turn.id, policyVersionId: 1 } },
      { characterId: 'pc_1', reconciliation: unchanged }
    );

    expect(eventLog.listRecent(sessionId, 1)).toEqual([
      expect.objectContaining({ visibility: 'public', turnId: turn.id, policyVersionId: 1 })
    ]);
  });
});
