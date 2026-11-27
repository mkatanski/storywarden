import {
  ActorsCampaignModule,
  type AdvancementDerivedStateLookup,
  type AdvancementDerivedStateProviderRegistry,
  type OwnedRuntimeCollectionsLookup,
  type SuggestCharacterCreation
} from '#domains/actors/index.js';
import type { LoadedSystemModule } from '#domains/game-system/index.js';
import { NarrativeCampaignModule } from '#domains/narrative/index.js';
import { ResolutionCampaignModule } from '#domains/resolution/index.js';
import { createRulesPackFromModule, type RulesPack } from '#domains/rules/index.js';
import type { Storage } from './storage.js';

/** The campaign record fields the campaign scope is bound to. */
export type CampaignCoordinates = {
  id: string;
  systemModuleId: string;
  systemModuleVersion: string;
};

export type CampaignRuntimeInput = {
  campaign: CampaignCoordinates;
  system: LoadedSystemModule;
  /** The registry the derived-state service resolves the system's advancement provider in. */
  advancementProviders: AdvancementDerivedStateProviderRegistry;
  advancementDerivedStateLookup?: AdvancementDerivedStateLookup;
  ownedRuntimeCollectionsLookup?: OwnedRuntimeCollectionsLookup;
  generateCharacterSuggestion?: SuggestCharacterCreation;
};

/**
 * The campaign scope: the app scope it was built on, its inputs, the rules pack built from the
 * pinned module, and the campaign-scope module of each domain; see `createCampaignRuntime`.
 */
export type CampaignRuntime = {
  storage: Storage;
  campaign: CampaignCoordinates;
  system: LoadedSystemModule;
  advancementDerivedStateLookup: AdvancementDerivedStateLookup | undefined;
  rulesPack: RulesPack;
  actors: ActorsCampaignModule;
  narrative: NarrativeCampaignModule;
  resolution: ResolutionCampaignModule;
};

/**
 * Builds the campaign-scope modules on the app scope, each after the modules it receives.
 * Everything here needs only a campaign and its pinned system module; onboarding uses this level
 * directly, before the campaign has a session. Construction writes nothing and indexes nothing.
 */
export function createCampaignRuntime(
  storage: Storage,
  input: CampaignRuntimeInput
): CampaignRuntime {
  const { campaign, system } = input;
  const rulesPack = createRulesPackFromModule(system);
  const actors = new ActorsCampaignModule({
    scope: {
      campaign,
      system,
      rulesPackId: rulesPack.id,
      dataDir: storage.dataDir,
      transaction: storage.transaction,
      advancementProviders: input.advancementProviders,
      advancementDerivedStateLookup: input.advancementDerivedStateLookup,
      ownedRuntimeCollectionsLookup: input.ownedRuntimeCollectionsLookup,
      generateCharacterSuggestion: input.generateCharacterSuggestion
    },
    actors: storage.actors,
    rules: storage.rules,
    combatantRemoval: storage.cadence.combatantRemover
  });
  const narrative = new NarrativeCampaignModule({
    scope: { campaignId: campaign.id, system },
    narrative: storage.narrative,
    actors: storage.actors,
    campaign: storage.campaign
  });

  return {
    storage,
    campaign,
    system,
    advancementDerivedStateLookup: input.advancementDerivedStateLookup,
    rulesPack,
    actors,
    narrative,
    resolution: new ResolutionCampaignModule(system, actors)
  };
}
