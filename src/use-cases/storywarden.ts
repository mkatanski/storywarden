import path from 'node:path';
import { loadConfig, type EnvInput } from '#infra/config/env.js';
import { builtInAdvancementProviders, openStorage } from '#composition/index.js';
import { createAgentRuntime } from '#infra/ai/create-agent-runtime.js';
import type { Storywarden } from './api/handles.js';
import { databaseFileIn } from './live-session/session-setup.js';
import { closeStorage } from './storage.js';
import { listCampaignSummaries } from './storywarden/campaign-records.js';
import { createCampaign, resumeCampaign } from './storywarden/campaigns.js';
import { listSystemSummaries } from './storywarden/systems.js';
import type { StorywardenContext, StorywardenOptions } from './storywarden/types.js';

export type { StorywardenOptions } from './storywarden/types.js';

/**
 * Opens the use-cases facade on the configured data directory. The facade opens the process's one
 * storage, and every onboarding handle, session handle and studio it opens shares it. `dispose()`
 * closes it, after which none of them can be used.
 */
export function openStorywarden(env: EnvInput, options: StorywardenOptions = {}): Storywarden {
  const config = loadConfig(env);
  const dataDir = path.resolve(config.dataDir);
  const storage = openStorage(databaseFileIn(dataDir));
  // One runtime per facade, shared by every session and studio it opens.
  const agentRuntime = options.agentRuntime ?? createAgentRuntime(config.ai);
  const context: StorywardenContext = {
    env,
    options: { ...options, agentRuntime },
    dataDir,
    storage,
    // Built once per process in composition; every module this facade loads is checked against it.
    advancementProviders: builtInAdvancementProviders
  };

  return {
    listSystems: () => listSystemSummaries(context.advancementProviders),
    listCampaigns: () => listCampaignSummaries(storage.campaign),
    createCampaign: (input) => createCampaign(context, input),
    resumeCampaign: (campaignId) => resumeCampaign(context, campaignId),
    dispose() {
      closeStorage(storage);
    }
  };
}
