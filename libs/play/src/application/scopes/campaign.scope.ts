import type { CampaignContext } from '@storywarden/shared/domain';
import type { SuggestCharacterCreation } from '@storywarden/characters';
import type { LoadedSystemModule } from '@storywarden/game-systems';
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
  generateCharacterSuggestion?: SuggestCharacterCreation;
};

/**
 * The campaign scope: the app scope it was built on, its inputs, the campaign's context as the
 * services take it, and the rules pack built from the pinned module. Everything here needs only a
 * campaign and its pinned system module; onboarding uses this level directly, before the campaign
 * has a session.
 */
export class CampaignScope {
  readonly appScope: AppScope;
  readonly campaign: CampaignCoordinates;
  readonly system: LoadedSystemModule;
  /** The campaign and its pin, as the services take them. */
  readonly campaignContext: CampaignContext;
  readonly generateCharacterSuggestion: SuggestCharacterCreation | undefined;
  readonly rulesPack: RulesPack;

  /** Builds the campaign's context and rules pack. Construction writes nothing and indexes nothing. */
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
      }
    };
    this.generateCharacterSuggestion = input.generateCharacterSuggestion;
    this.rulesPack = createRulesPackFromModule(system);
  }
}
