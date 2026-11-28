import type { EnvInput } from '@storywarden/core/config';
import type { Storywarden } from './application/api/handles.types';
import { StorywardenService } from './application/storywarden/storywarden.service';
import type { StorywardenOptions } from './application/storywarden/storywarden.types';
import { createPlayApplication } from './play-application.entry';

/**
 * Opens the use-cases facade on the configured data directory, with the system modules and the
 * built MCP server at the paths the app passes in. The facade creates the process's one
 * application context, with its database connection and agent runtime, and every onboarding
 * handle, session handle and studio it opens shares them. `dispose()` closes the context, after
 * which none of them can be used; disposing twice is safe. When building the facade on the context
 * fails, the context is closed before the error is rethrown.
 */
export async function openStorywarden(
  env: EnvInput,
  options: StorywardenOptions
): Promise<Storywarden> {
  const app = await createPlayApplication({
    env,
    systemsRoot: options.systemsRoot,
    agentRuntime: options.agentRuntime,
    characterRulesLookups: options.characterRulesLookups
  });

  try {
    return { ...app.get(StorywardenService).open(env, options), dispose: () => app.close() };
  } catch (error) {
    await app.close();
    throw error;
  }
}
