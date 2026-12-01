import { describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { DrizzleEventLogRepository } from '@storywarden/audit/testing';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import { drizzleDatabaseOn } from '@storywarden/core/testing';
import { listCheckpointLabels } from './session-records';

const SESSION_ID = 'session-1';
const outsideATurn = { visibility: 'public', turn: undefined } as const;

describe('listCheckpointLabels', () => {
  it("lists the labels of the session's latest checkpoints, oldest first and each once, however many other events came between", () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const eventLog = new DrizzleEventLogRepository(drizzleDatabaseOn(db));
    for (const label of ['camp', 'gate', 'camp', 'vault']) {
      eventLog.append(SESSION_ID, 'checkpoint_saved', { checkpointId: label, label }, outsideATurn);
      for (let roll = 1; roll <= 20; roll += 1) {
        eventLog.append(SESSION_ID, 'dice_rolled', { total: roll }, outsideATurn);
      }
    }

    expect(listCheckpointLabels(eventLog, SESSION_ID, 20)).toEqual(['camp', 'gate', 'vault']);
    expect(listCheckpointLabels(eventLog, SESSION_ID, 3)).toEqual(['gate', 'camp', 'vault']);
    expect(listCheckpointLabels(eventLog, 'other-session', 20)).toEqual([]);
    db.close();
  });
});
