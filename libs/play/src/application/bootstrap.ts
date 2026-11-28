import { AgentRuntime } from '@storywarden/core/ai';
import type { EnvInput } from '@storywarden/core/config';
import { createPlayApplication } from '../play-application';
import { createLiveNarration } from './live-session/narration';
import { createSessionHandle } from './live-session/session-handle';
import {
  databaseFileIn,
  resolveLiveSessionTarget,
  setUpLiveSession,
  type LiveSessionSetupOptions,
  type LiveSessionTarget
} from './live-session/session-setup';
import type {
  LiveSession,
  LiveSessionOptions,
  StandaloneLiveSession
} from './live-session/live-session.types';
import { AppScope } from './scopes';

export type { LiveSession, StandaloneLiveSession } from './live-session/live-session.types';

function buildLiveSession(
  appScope: AppScope,
  target: LiveSessionTarget,
  options: LiveSessionSetupOptions
): LiveSession {
  const setup = setUpLiveSession(appScope, target, options);
  const { agentRuntime, dataFile, sessionId } = setup;
  const narration = createLiveNarration(setup);

  return {
    ...createSessionHandle(setup, narration),
    dataFile,
    model: agentRuntime.description.model,
    runOpening: narration.runOpening,
    listEvents(limit = 50) {
      return appScope.eventLog.listRecent(sessionId, limit).reverse();
    }
  };
}

/**
 * Opens (or resumes) a campaign session on an app scope the caller owns, with the caller's agent
 * runtime, and returns its typed handle. The facade passes its own app scope and runtime, so every
 * session it opens shares that one connection, and the facade closes it. The session plays in the
 * app scope's data directory, with the rules lookups of the app scope's context.
 */
export function openLiveSession(
  appScope: AppScope,
  env: EnvInput,
  options: Omit<LiveSessionSetupOptions, 'dataDir' | 'characterRulesLookups'>
): LiveSession {
  const target = resolveLiveSessionTarget(env, { ...options, dataDir: appScope.dataDir });

  return buildLiveSession(appScope, target, options);
}

/**
 * Opens (or resumes) a campaign session backed by SQLite in an application context of its own, for
 * a caller without a facade (specs and scripts). The handle owns that context: `close()` closes it,
 * and a failed setup closes it before the error is rethrown. The ids are checked before anything
 * opens.
 */
export async function createLiveSession(
  env: EnvInput,
  options: LiveSessionOptions
): Promise<StandaloneLiveSession> {
  const target = resolveLiveSessionTarget(env, options);
  const app = await createPlayApplication({
    env,
    dataFile: databaseFileIn(target.dataDir),
    systemsRoot: options.systemsRoot,
    agentRuntime: options.agentRuntime,
    characterRulesLookups: options.characterRulesLookups
  });

  try {
    const agentRuntime = app.get<AgentRuntime>(AgentRuntime);

    return {
      ...buildLiveSession(AppScope.fromContext(app), target, { ...options, agentRuntime }),
      close: () => app.close()
    };
  } catch (error) {
    await app.close();
    throw error;
  }
}
