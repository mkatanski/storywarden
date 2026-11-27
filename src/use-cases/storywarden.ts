import path from 'node:path';
import { loadConfig, type EnvInput } from '#infra/config/env.js';
import type { AppConfig } from '#infra/config/types.js';
import { createAgentRuntime } from '#infra/ai/create-agent-runtime.js';
import type { AgentRuntime } from '#infra/ai/runtime.js';
import type { Storywarden } from './api/handles.js';
import { databaseFileIn } from './live-session/session-setup.js';
import { AppScope, builtInAdvancementProviders } from './scopes/index.js';
import { listCampaignSummaries } from './storywarden/campaign-records.js';
import { createCampaign, resumeCampaign } from './storywarden/campaigns.js';
import { listSystemSummaries } from './storywarden/systems.js';
import type { StorywardenContext, StorywardenOptions } from './storywarden/types.js';

export type { StorywardenOptions } from './storywarden/types.js';

/**
 * The facade's one agent runtime: the injected one, or the configured provider's. When building
 * it fails, the app scope the facade opened is closed before the error is rethrown.
 */
function facadeAgentRuntime(
  appScope: AppScope,
  config: AppConfig,
  options: StorywardenOptions
): AgentRuntime {
  try {
    return options.agentRuntime ?? createAgentRuntime(config.ai);
  } catch (error) {
    appScope.close();
    throw error;
  }
}

/**
 * Opens the use-cases facade on the configured data directory, with the system modules and the
 * built MCP server at the paths the app passes in. The facade opens the process's one app scope,
 * and every onboarding handle, session handle and studio it opens shares it. `dispose()` closes
 * it, after which none of them can be used.
 */
export function openStorywarden(env: EnvInput, options: StorywardenOptions): Storywarden {
  const config = loadConfig(env);
  const dataDir = path.resolve(config.dataDir);
  const appScope = AppScope.open(databaseFileIn(dataDir));
  // One runtime per facade, shared by every session and studio it opens.
  const agentRuntime = facadeAgentRuntime(appScope, config, options);
  const context: StorywardenContext = {
    env,
    options: { ...options, agentRuntime },
    appScope,
    // Built once per process in `scopes/`; every module this facade loads is checked against it.
    advancementProviders: builtInAdvancementProviders
  };

  return {
    listSystems: () => listSystemSummaries(options.systemsRoot, context.advancementProviders),
    listCampaigns: () => listCampaignSummaries(appScope.campaign),
    createCampaign: (input) => createCampaign(context, input),
    resumeCampaign: (campaignId) => resumeCampaign(context, campaignId),
    dispose() {
      appScope.close();
    }
  };
}
