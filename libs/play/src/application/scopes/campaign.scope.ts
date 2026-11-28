import type {
  AdvancementDerivedStateLookup,
  CharactersCampaignContext,
  OwnedRuntimeCollectionsLookup,
  SuggestCharacterCreation
} from '@storywarden/characters';
import type { LoadedSystemModule } from '@storywarden/game-systems';
import { NarrativeCampaignModule } from '@storywarden/narrative';
import { ResolutionCampaignModule } from '@storywarden/checks';
import { createRulesPackFromModule, type RulesPack } from '@storywarden/rules';
import type { AppScope } from './app.scope';

/** The campaign record fields the campaign scope is bound to. */
export type CampaignCoordinates = {
  id: string;
  systemModuleId: string;
  systemModuleVersion: string;
};

export type CampaignScopeInput = {
  campaign: CampaignCoordinates;
  system: LoadedSystemModule;
  advancementDerivedStateLookup?: AdvancementDerivedStateLookup;
  ownedRuntimeCollectionsLookup?: OwnedRuntimeCollectionsLookup;
  generateCharacterSuggestion?: SuggestCharacterCreation;
};

/**
 * The campaign scope: the app scope it was built on, its inputs, the campaign's context as the
 * character services take it, the rules pack built from the pinned module, and the campaign-scope
 * module of each library that is not a Nest module yet. Everything here needs only a campaign and
 * its pinned system module; onboarding uses this level directly, before the campaign has a
 * session.
 */
export class CampaignScope {
  readonly appScope: AppScope;
  readonly campaign: CampaignCoordinates;
  readonly system: LoadedSystemModule;
  /** The campaign, its pin and the lookups its caller supplies, for every characters call. */
  readonly campaignContext: CharactersCampaignContext;
  readonly generateCharacterSuggestion: SuggestCharacterCreation | undefined;
  readonly rulesPack: RulesPack;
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
    this.campaignContext = {
      campaignId: campaign.id,
      system: {
        systemModuleId: campaign.systemModuleId,
        systemModuleVersion: campaign.systemModuleVersion
      },
      advancementDerivedStateLookup: input.advancementDerivedStateLookup,
      ownedRuntimeCollectionsLookup: input.ownedRuntimeCollectionsLookup
    };
    this.generateCharacterSuggestion = input.generateCharacterSuggestion;
    this.rulesPack = createRulesPackFromModule(system);
    this.narrative = new NarrativeCampaignModule({
      scope: { campaignId: campaign.id, system },
      narrative: appScope.narrative,
      characters: appScope.characters.characters,
      campaign: appScope.campaign
    });
    this.resolution = new ResolutionCampaignModule(
      this.campaignContext,
      system,
      appScope.characters.subjectSheets
    );
  }
}
