import { Query } from '@nestjs/cqrs';
import type { CampaignPolicy, GmEnginePolicy, GmPolicySummary } from '@storywarden/campaigns';
import type { LoadedSystemModule } from '@storywarden/game-systems';
import type { CampaignContext } from '@storywarden/shared/domain';
import type { PromptBundle } from '../ports/prompt-bundles.port';

/** What the GM plays a campaign with: its pinned module, its active policy and its prompts. */
export type CampaignRuntimeResources = {
  policy: CampaignPolicy;
  enginePolicy: GmEnginePolicy;
  policySummary: GmPolicySummary;
  /** The GM's prompt fragments, in the policy's locale. */
  promptBundle: PromptBundle;
  system: LoadedSystemModule;
};

/**
 * The campaign's runtime resources as they are now: the pinned module, the active policy file and
 * the GM's prompt bundle, so a policy version activated since the last read applies.
 */
export class GetRuntimeResourcesQuery extends Query<CampaignRuntimeResources> {
  constructor(readonly campaign: CampaignContext) {
    super();
  }
}
