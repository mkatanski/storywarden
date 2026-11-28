import type { EnvInput } from '@storywarden/core/config';
import { LiveSessions } from './application/live-session/live-sessions';
import { databaseFileIn, resolveLiveSessionTarget } from './application/live-session/session-setup';
import type {
  LiveSessionOptions,
  StandaloneLiveSession
} from './application/live-session/live-session.types';
import { createPlayApplication } from './play-application.entry';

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
    mcpServerEntry: options.mcpServerEntry,
    agentRuntime: options.agentRuntime,
    characterRulesLookups: options.characterRulesLookups
  });

  try {
    return { ...app.get(LiveSessions).open(options), close: () => app.close() };
  } catch (error) {
    await app.close();
    throw error;
  }
}
