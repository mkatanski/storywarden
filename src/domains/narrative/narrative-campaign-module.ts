import type { ActorsModule } from '#domains/actors/index.js';
import type { CampaignModule } from '#domains/campaign/index.js';
import { NarrativeContextService } from './context-service.js';
import type { NarrativeModule } from './narrative-module.js';
import type { NarrativeSystem } from './ports.js';
import { NarrativeRefResolver } from './ref-resolver.js';
import { NarrativeStateService } from './service.js';

/** The campaign the narrative campaign module is built for, and its pinned module. */
export type NarrativeCampaignScope = {
  campaignId: string;
  system: NarrativeSystem;
};

/** What the narrative campaign module receives: its scope and the modules it imports. */
export type NarrativeCampaignModuleDeps = {
  scope: NarrativeCampaignScope;
  narrative: NarrativeModule;
  actors: ActorsModule;
  campaign: CampaignModule;
};

/**
 * The narrative domain at campaign scope: the campaign's narrative state, checked against the
 * pinned module's narrative definitions, and the bounded narrative context of the GM packet.
 */
export class NarrativeCampaignModule {
  readonly narrativeStateService: NarrativeStateService;
  readonly narrativeContextService: NarrativeContextService;

  constructor({ scope, narrative, actors, campaign }: NarrativeCampaignModuleDeps) {
    const { campaignId } = scope;

    this.narrativeStateService = new NarrativeStateService({
      campaignId,
      definitions: scope.system.narrative?.definitions,
      resolver: new NarrativeRefResolver({
        campaignId,
        campaigns: campaign.campaigns,
        characters: actors.characters,
        narrativeRefs: narrative.narrativeRefs
      }),
      refs: narrative.narrativeRefs,
      relationships: narrative.relationships,
      consequences: narrative.narrativeConsequences,
      threads: narrative.narrativeThreads
    });
    this.narrativeContextService = new NarrativeContextService({
      campaignId,
      relationships: narrative.relationships,
      consequences: narrative.narrativeConsequences,
      threads: narrative.narrativeThreads
    });
  }
}
