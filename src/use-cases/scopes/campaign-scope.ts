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
import type { AppScope } from './app-scope.js';

/** The campaign record fields the campaign scope is bound to. */
export type CampaignCoordinates = {
  id: string;
  systemModuleId: string;
  systemModuleVersion: string;
};

export type CampaignScopeInput = {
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
 * pinned module, and the campaign-scope module of each domain. Everything here needs only a
 * campaign and its pinned system module; onboarding uses this level directly, before the campaign
 * has a session.
 */
export class CampaignScope {
  readonly appScope: AppScope;
  readonly campaign: CampaignCoordinates;
  readonly system: LoadedSystemModule;
  readonly advancementDerivedStateLookup: AdvancementDerivedStateLookup | undefined;
  readonly rulesPack: RulesPack;
  readonly actors: ActorsCampaignModule;
  readonly narrative: NarrativeCampaignModule;
  readonly resolution: ResolutionCampaignModule;

  /**
   * Builds the campaign-scope modules on the app scope, each after the modules it receives.
   * Construction writes nothing and indexes nothing.
   */
  constructor(appScope: AppScope, input: CampaignScopeInput) {
    const { campaign, system } = input;

    this.appScope = appScope;
    this.campaign = campaign;
    this.system = system;
    this.advancementDerivedStateLookup = input.advancementDerivedStateLookup;
    this.rulesPack = createRulesPackFromModule(system);
    this.actors = new ActorsCampaignModule({
      scope: {
        campaign,
        system,
        rulesPackId: this.rulesPack.id,
        dataDir: appScope.dataDir,
        transaction: appScope.transaction,
        advancementProviders: input.advancementProviders,
        advancementDerivedStateLookup: input.advancementDerivedStateLookup,
        ownedRuntimeCollectionsLookup: input.ownedRuntimeCollectionsLookup,
        generateCharacterSuggestion: input.generateCharacterSuggestion
      },
      actors: appScope.actors,
      rules: appScope.rules,
      combatantRemoval: appScope.cadence.combatantRemover
    });
    this.narrative = new NarrativeCampaignModule({
      scope: { campaignId: campaign.id, system },
      narrative: appScope.narrative,
      actors: appScope.actors,
      campaign: appScope.campaign
    });
    this.resolution = new ResolutionCampaignModule(system, this.actors);
  }
}
