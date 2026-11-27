import path from 'node:path';
import { loadConfig, type EnvInput } from '#infra/config/env.js';
import { openStorage } from '#composition/index.js';
import { type PlayMode, StudioService } from '#domains/campaign/index.js';
import { createAgentRuntime } from '#infra/ai/create-agent-runtime.js';
import type { AgentRuntime } from '#infra/ai/runtime.js';
import { promiseTry } from '#shared/promise-try.js';
import { createDraftGenerator } from './studio/draft-agent.js';
import {
  DEFAULT_CAMPAIGN_ID,
  DEFAULT_CAMPAIGN_NAME,
  DEFAULT_CAMPAIGN_SYSTEM_MODULE_ID,
  DEFAULT_CAMPAIGN_SYSTEM_MODULE_VERSION
} from './live-session/defaults.js';

type LocalStudioOptions = {
  autoPromote?: boolean;
  campaignId?: string;
  campaignName?: string;
  dataDir?: string;
  /** The runtime the draft agent runs on; defaults to the configured provider. */
  agentRuntime?: AgentRuntime;
  playMode?: PlayMode;
};

export function createLocalStudio(env: EnvInput, options: LocalStudioOptions) {
  const config = loadConfig(env);
  const dataDir = path.resolve(options.dataDir ?? config.dataDir);
  // The studio opens storage of its own; it shares the process's storage in SW-66 part 2.
  const { campaigns, canon } = openStorage(path.join(dataDir, 'codex-dm.sqlite')).campaign;
  const campaignId = options.campaignId ?? DEFAULT_CAMPAIGN_ID;

  // An existing campaign keeps its pinned module; a new one gets the live session's default.
  campaigns.ensure({
    id: campaignId,
    name: options.campaignName ?? DEFAULT_CAMPAIGN_NAME,
    playMode: options.playMode ?? 'solo',
    systemModuleId: DEFAULT_CAMPAIGN_SYSTEM_MODULE_ID,
    systemModuleVersion: DEFAULT_CAMPAIGN_SYSTEM_MODULE_VERSION
  });

  return new StudioService({
    generateDraft: createDraftGenerator(options.agentRuntime ?? createAgentRuntime(config.ai)),
    promoteDraft:
      options.autoPromote === false
        ? undefined
        : ({ draft, markdown }) =>
            promiseTry(() =>
              canon.promote({
                campaignId,
                kind: 'campaign_draft',
                title: draft.title,
                body: markdown
              })
            )
  });
}
