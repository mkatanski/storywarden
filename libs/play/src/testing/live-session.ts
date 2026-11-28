import type { EnvInput } from '@storywarden/core/config';
import { LiveSessions } from '../application/live-session/live-sessions';
import {
  databaseFileIn,
  resolveLiveSessionTarget
} from '../application/live-session/live-session-target';
import type {
  LiveSessionOptions,
  StandaloneLiveSession
} from '../application/live-session/live-session.types';
import { createPlayApplication } from './play-application';

/**
 * Opens (or resumes) a campaign session backed by SQLite in an application context of its own, for
 * a spec without a facade. The handle owns that context: `close()` closes it, and a failed opening
 * closes it before the error is rethrown. The ids are checked before anything opens.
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
    mcpServerEntry: options.mcpServerEntry,
    agentRuntime: options.agentRuntime,
    characterRulesLookups: options.characterRulesLookups
  });

  try {
    return { ...(await app.get(LiveSessions).open(options)), close: () => app.close() };
  } catch (error) {
    await app.close();
    throw error;
  }
}
