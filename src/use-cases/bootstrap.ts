import type { EnvInput } from '#infra/config/env.js';
import { createLiveNarration } from './live-session/narration.js';
import { createSessionHandle } from './live-session/session-handle.js';
import { setUpLiveSession } from './live-session/session-setup.js';
import type { LiveSession, LiveSessionOptions } from './live-session/types.js';

export type { LiveSession } from './live-session/types.js';

/**
 * Opens (or resumes) a campaign session backed by SQLite and returns its typed handle, plus what
 * the facade and the tests that build a session without it still use.
 */
export function createLiveSession(env: EnvInput, options: LiveSessionOptions = {}): LiveSession {
  const setup = setUpLiveSession(env, options);
  const { agentRuntime, dataFile, storage, sessionId } = setup;
  const narration = createLiveNarration(setup, options);

  return {
    ...createSessionHandle(setup, narration),
    dataFile,
    model: agentRuntime.description.model,
    runOpening: narration.runOpening,
    listEvents(limit = 50) {
      return storage.eventLog.listRecent(sessionId, limit).reverse();
    }
  };
}
