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
import { AppScope } from './scopes/index.js';

export type { LiveSession, StandaloneLiveSession } from './live-session/types.js';

function buildLiveSession(
  appScope: AppScope,
  target: LiveSessionTarget,
  env: EnvInput,
  options: LiveSessionOptions
): LiveSession {
  const setup = setUpLiveSession(appScope, target, env, options);
  const { agentRuntime, dataFile, sessionId } = setup;
  const narration = createLiveNarration(setup);

  return {
    ...createSessionHandle(setup, narration),
    dataFile,
    model: agentRuntime.description.model,
    runOpening: narration.runOpening,
    listEvents(limit = 50) {
      return appScope.audit.eventLog.listRecent(sessionId, limit).reverse();
    }
  };
}

/**
 * Opens (or resumes) a campaign session on an app scope the caller owns, and returns its typed
 * handle. The facade passes its own app scope, so every session it opens shares that one
 * connection, and the facade closes it. The session plays in the app scope's data directory.
 */
export function openLiveSession(
  appScope: AppScope,
  env: EnvInput,
  options: Omit<LiveSessionOptions, 'dataDir'> = {}
): LiveSession {
  const target = resolveLiveSessionTarget(env, { ...options, dataDir: appScope.dataDir });

  return buildLiveSession(appScope, target, env, options);
}

/**
 * Opens (or resumes) a campaign session backed by SQLite with an app scope of its own, for a
 * caller without a facade (tests and scripts). The handle owns that app scope: `close()` closes
 * it, and a failed setup closes it before the error is rethrown. The ids are checked before
 * anything opens.
 */
export function createLiveSession(
  env: EnvInput,
  options: LiveSessionOptions = {}
): StandaloneLiveSession {
  const target = resolveLiveSessionTarget(env, options);
  const appScope = AppScope.open(databaseFileIn(target.dataDir));

  try {
    return {
      ...buildLiveSession(appScope, target, env, options),
      close() {
        appScope.close();
      }
    };
  } catch (error) {
    appScope.close();
    throw error;
  }
}
