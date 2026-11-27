import { afterEach, describe, it } from 'vitest';
import { expect } from '../../support/expect.js';
import { defined } from '../../support/defined.js';
import { saveSessionCheckpoint } from '#use-cases/live-session/checkpoint-saving.js';
import {
  closeSessionFixtures,
  createSessionFixture,
  SESSION_ID
} from '../../support/session-runtime-fixture.js';

afterEach(closeSessionFixtures);

describe('saveSessionCheckpoint', () => {
  it('saves a checkpoint for the session', async () => {
    const { storage, campaignRuntime } = await createSessionFixture();

    const checkpointId = await saveSessionCheckpoint(campaignRuntime, SESSION_ID, 'camp');
    const latest = defined(storage.audit.eventLog.listRecent(SESSION_ID, 1).at(0), 'latest event');

    expect(checkpointId).toEqual(expect.any(String));
    expect(latest.kind).toBe('checkpoint_saved');
    expect(latest.payload).toEqual({ checkpointId, label: 'camp' });
  });

  it('refuses a checkpoint when the session row is missing', async () => {
    const { campaignRuntime } = await createSessionFixture();

    await expect(saveSessionCheckpoint(campaignRuntime, 'missing-session', 'camp')).rejects.toThrow(
      'Missing session: missing-session'
    );
  });
});
