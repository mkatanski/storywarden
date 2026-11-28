import type { CharacterRepository } from '@storywarden/characters';
import type { CampaignModule } from '@storywarden/campaigns';
import { NarrativeContextService } from './application/narrative-context.service';
import type { NarrativeModule } from './narrative.module';
import type { NarrativeSystem } from './application/ports/narrative-system-source.port';
import { NarrativeRefResolver } from './application/narrative-ref-resolver';
import { NarrativeStateService } from './application/narrative-state.service';

/** The campaign the narrative campaign module is built for, and its pinned module. */
export type NarrativeCampaignScope = {
  campaignId: string;
  system: NarrativeSystem;
};

/** What the narrative campaign module receives: its scope and the modules it imports. */
export type NarrativeCampaignModuleDeps = {
  scope: NarrativeCampaignScope;
  narrative: NarrativeModule;
  characters: CharacterRepository;
  campaign: CampaignModule;
};

/**
 * The narrative domain at campaign scope: the campaign's narrative state, checked against the
 * pinned module's narrative definitions, and the bounded narrative context of the GM packet.
 */
export class NarrativeCampaignModule {
  readonly narrativeStateService: NarrativeStateService;
  readonly narrativeContextService: NarrativeContextService;

  constructor({ scope, narrative, characters, campaign }: NarrativeCampaignModuleDeps) {
    const { campaignId } = scope;

    this.narrativeStateService = new NarrativeStateService({
      campaignId,
      definitions: scope.system.narrative?.definitions,
      resolver: new NarrativeRefResolver({
        campaignId,
        campaigns: campaign.campaigns,
        characters,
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
