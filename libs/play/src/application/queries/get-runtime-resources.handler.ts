import path from 'node:path';
import { QueryBus, QueryHandler, type IQueryHandler } from '@nestjs/cqrs';
import {
  GetActivePolicyQuery,
  buildCampaignDir,
  buildGmEnginePolicy,
  buildGmPolicySummary,
  toDirectoryUrl
} from '@storywarden/campaigns';
import { DatabaseOptions } from '@storywarden/core/database';
import { GameSystemRegistry } from '@storywarden/game-systems';
import { DEFAULT_PROMPT_FRAGMENTS } from '../live-session/defaults';
import { PromptBundles } from '../ports/prompt-bundles.port';
import {
  GetRuntimeResourcesQuery,
  type CampaignRuntimeResources
} from './get-runtime-resources.query';

/**
 * Loads the pinned module from the registry, which loads it once, then reads the active policy
 * through the campaigns context, then resolves the prompt bundle from the campaign's folder in
 * the data directory and the module's prompts. A module that fails to load wins over a missing
 * campaign or policy file; a missing pinned policy file is an error.
 */
@QueryHandler(GetRuntimeResourcesQuery)
export class GetRuntimeResourcesHandler implements IQueryHandler<GetRuntimeResourcesQuery> {
  constructor(
    private readonly database: DatabaseOptions,
    private readonly systems: GameSystemRegistry,
    private readonly queryBus: QueryBus,
    private readonly promptBundles: PromptBundles
  ) {}

  async execute({ campaign }: GetRuntimeResourcesQuery): Promise<CampaignRuntimeResources> {
    const campaignDir = buildCampaignDir(path.dirname(this.database.file), campaign.campaignId);
    const system = this.systems.get(campaign.system);
    const policy = await this.queryBus.execute(new GetActivePolicyQuery(campaign));

    return {
      policy,
      enginePolicy: buildGmEnginePolicy(policy),
      policySummary: buildGmPolicySummary(policy),
      promptBundle: this.promptBundles.resolve({
        campaignDir: toDirectoryUrl(campaignDir),
        locale: policy.engine.locale,
        modulePromptsRoot: toDirectoryUrl(system.promptsRoot),
        defaultLocale: system.defaultLocale,
        fragments: DEFAULT_PROMPT_FRAGMENTS
      }),
      system
    };
  }
}
