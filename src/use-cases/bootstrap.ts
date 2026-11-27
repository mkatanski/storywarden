import { openStorage, type Storage } from '#composition/index.js';
import type { EnvInput } from '#infra/config/env.js';
import { createLiveNarration } from './live-session/narration.js';
import { createSessionHandle } from './live-session/session-handle.js';
import {
  databaseFileIn,
  resolveLiveSessionTarget,
  setUpLiveSession,
  type LiveSessionTarget
} from './live-session/session-setup.js';
import type {
  LiveSession,
  LiveSessionOptions,
  StandaloneLiveSession
} from './live-session/types.js';
import { closeStorage } from './storage.js';

export type { LiveSession, StandaloneLiveSession } from './live-session/types.js';

function buildLiveSession(
  storage: Storage,
  target: LiveSessionTarget,
  env: EnvInput,
  options: LiveSessionOptions
): LiveSession {
  const setup = setUpLiveSession(storage, target, env, options);
  const { agentRuntime, dataFile, sessionId } = setup;
  const narration = createLiveNarration(setup);

  return {
    ...createSessionHandle(setup, narration),
    dataFile,
    model: agentRuntime.description.model,
    runOpening: narration.runOpening,
    listEvents(limit = 50) {
      return storage.audit.eventLog.listRecent(sessionId, limit).reverse();
    }
  };
}

/**
 * Opens (or resumes) a campaign session on storage the caller owns, and returns its typed handle.
 * The facade passes its own storage, so every session it opens shares that one connection, and
 * the facade closes it. The session plays in the storage's data directory; `options.dataDir` is
 * ignored.
 */
export function openLiveSession(
  storage: Storage,
  env: EnvInput,
  options: LiveSessionOptions = {}
): LiveSession {
  const target = resolveLiveSessionTarget(env, { ...options, dataDir: storage.dataDir });

  return buildLiveSession(storage, target, env, options);
}

/**
 * Opens (or resumes) a campaign session backed by SQLite with storage of its own, for a caller
 * without a facade (tests and scripts). The handle owns that storage: `close()` closes it, and a
 * failed setup closes it before the error is rethrown. The ids are checked before anything opens.
 */
export function createLiveSession(
  env: EnvInput,
  options: LiveSessionOptions = {}
): StandaloneLiveSession {
  const target = resolveLiveSessionTarget(env, options);
  const storage = openStorage(databaseFileIn(target.dataDir));

  try {
    return {
      ...buildLiveSession(storage, target, env, options),
      close() {
        closeStorage(storage);
      }
    };
  } catch (error) {
    closeStorage(storage);
    throw error;
  }
}
