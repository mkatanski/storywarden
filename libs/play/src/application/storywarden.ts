import type { EnvInput } from '@storywarden/core/config';
import { AgentRuntime } from '@storywarden/core/ai';
import { builtInAdvancementProviders } from '@storywarden/game-systems';
import { createPlayApplication } from '../play-application';
import type { Storywarden } from './api/handles.types';
import { AppScope } from './scopes';
import { listCampaignSummaries } from './storywarden/campaign-records';
import { createCampaign, resumeCampaign } from './storywarden/campaigns';
import { listSystemSummaries } from './storywarden/systems';
import type { StorywardenContext, StorywardenOptions } from './storywarden/storywarden.types';

export type { StorywardenOptions } from './storywarden/storywarden.types';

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
  const app = await createPlayApplication({ env, agentRuntime: options.agentRuntime });

  try {
    const appScope = AppScope.fromContext(app);
    const context: StorywardenContext = {
      env,
      // The context's runtime: the injected one, or the configured provider's.
      options: { ...options, agentRuntime: app.get<AgentRuntime>(AgentRuntime) },
      appScope,
      // Built once per process in game-systems; every module this facade loads is checked against it.
      advancementProviders: builtInAdvancementProviders
    };

    return {
      listSystems: () => listSystemSummaries(options.systemsRoot, context.advancementProviders),
      listCampaigns: () => listCampaignSummaries(appScope.campaign),
      createCampaign: (input) => createCampaign(context, input),
      resumeCampaign: (campaignId) => resumeCampaign(context, campaignId),
      dispose: () => app.close()
    };
  } catch (error) {
    await app.close();
    throw error;
  }
}
