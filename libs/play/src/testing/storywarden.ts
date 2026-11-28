import type { EnvInput } from '@storywarden/core/config';
import type { AppPaths } from '../application/api/app-paths.types';
import type { Storywarden } from '../application/api/handles.types';
import { StorywardenService } from '../application/storywarden/storywarden.service';
import type { StorywardenOptions } from '../application/storywarden/storywarden.types';
import { createPlayApplication } from '../play-application.entry';
import type { PlayModuleOptions } from '../play.module';

/**
 * What a spec opens the facade with: the app's paths, its injections into the facade, and the
 * agent runtime and rules lookups it replaces in the application context.
 */
export type OpenStorywardenOptions = AppPaths &
  StorywardenOptions &
  Pick<PlayModuleOptions, 'agentRuntime' | 'characterRulesLookups'>;

/** The facade on an application context of its own, which `dispose()` closes. */
export type DisposableStorywarden = Storywarden & {
  dispose(): Promise<void>;
};

/**
 * Opens the use-cases facade on an application context of `PlayModule` of its own, as the TUI does
 * on its `TuiModule`, on the configured data directory. Every onboarding handle, session handle
 * and studio it opens shares the context; `dispose()` closes it, and disposing twice is safe. When
 * building the facade fails, the context is closed before the error is rethrown.
 */
export async function openStorywarden(
  env: EnvInput,
  options: OpenStorywardenOptions
): Promise<DisposableStorywarden> {
  const app = await createPlayApplication({
    env,
    systemsRoot: options.systemsRoot,
    mcpServerEntry: options.mcpServerEntry,
    agentRuntime: options.agentRuntime,
    characterRulesLookups: options.characterRulesLookups
  });

  try {
    const facade = app.get(StorywardenService).open({
      generateCharacterSuggestion: options.generateCharacterSuggestion
    });
    return { ...facade, dispose: () => app.close() };
  } catch (error) {
    await app.close();
    throw error;
  }
}
