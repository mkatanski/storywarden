import { describe, it } from 'vitest';
import { expect } from '../../../support/expect.js';
import { createDatabase, runMigrations } from '#infra/db/database.js';
import { SqliteCampaignRepository } from '#domains/campaign/campaign-repository.js';
import { SqliteSessionRepository } from '#domains/campaign/sessions/session-repository.js';
import { SqliteEventLog } from '#domains/audit/event-log.js';
import { SqliteTurnRepository } from '#domains/audit/turn-repository.js';
import { CharacterReconciliationRecorder } from '#domains/actors/state/character-reconciliation-recorder.js';
import { SqliteRuntimeSubjectResourceRepository } from '#domains/actors/state/runtime-subject-resource-repository.js';
import type { CharacterStateReconciliation } from '#domains/actors/state/projection-service.js';
import type { EventMetadata } from '#domains/audit/types.js';

const unchanged: CharacterStateReconciliation = {
  trigger: 'startup',
  initializedResources: [],
  clampedResources: [],
  maxValueChangedResources: [],
  visibilityChangedResources: []
};

/** A session with resources `stamina` (public) and `focus` (owner audit) on character `pc_1`. */
function seedRecorder(getEventMetadata: () => EventMetadata | undefined = () => undefined) {
  const db = createDatabase(':memory:');
  runMigrations(db);

  const campaignId = new SqliteCampaignRepository(db).create({
    name: 'Ashfall',
    playMode: 'solo',
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0'
  });
  const sessionId = new SqliteSessionRepository(db).create({ campaignId, title: 'Session 1' });
  const turns = new SqliteTurnRepository(db);
  const eventLog = new SqliteEventLog(db);
  const resources = new SqliteRuntimeSubjectResourceRepository(db);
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

  const recorder = new CharacterReconciliationRecorder({
    sessionId,
    getEventMetadata,
    eventLog,
    resources
  });

  return { recorder, eventLog, sessionId, turns };
}

describe('CharacterReconciliationRecorder', () => {
  it('keeps reconciliation events restrictive when the payload includes prior hidden visibility', () => {
    const { recorder, eventLog, sessionId } = seedRecorder();
    const visibilityChangedResources = [
      {
        resourceId: 'stamina',
        fromVisibility: 'gm_hidden' as const,
        toVisibility: 'public' as const
      }
    ];

    recorder.record({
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
    const { recorder, eventLog, sessionId } = seedRecorder();

    recorder.record({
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

  it('reads the turn metadata when it records, not when it was built', () => {
    const turnContext: { metadata?: EventMetadata } = {};
    const { recorder, eventLog, sessionId, turns } = seedRecorder(() => turnContext.metadata);
    const turn = turns.start({ sessionId, policyVersionId: 1 });

    turnContext.metadata = { turnId: turn.id, policyVersionId: 1 };
    recorder.record({ characterId: 'pc_1', reconciliation: unchanged });

    expect(eventLog.listRecent(sessionId, 1)).toEqual([
      expect.objectContaining({ visibility: 'public', turnId: turn.id, policyVersionId: 1 })
    ]);
  });
});
