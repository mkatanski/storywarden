import type { CampaignOnboarding, SessionOpened } from '../api/handles.types';
import { createCampaignCharacters } from '../characters/campaign-characters';
import { toCampaignInfo } from '../campaign-info';
import { CampaignScope } from '../scopes';
import { openCampaignSession } from './session-opening';
import { loadInstalledSystem, resolveAdvancementLookup } from './systems';
import type { CampaignRecord, StorywardenContext } from './storywarden.types';

/**
 * The campaign scope on the facade's app scope, for character work before the campaign has a
 * session. The pinned module loads once, and the advancement lookup defaults to the one of its
 * provider.
 */
function createOnboardingScope(context: StorywardenContext, campaign: CampaignRecord) {
  const { appScope, options } = context;
  const { advancementProviders } = appScope;
  // A campaign pinned to a missing system fails with `Installed system not found: <id>@<version>`.
  const system = loadInstalledSystem(appScope.systems, campaign);

  return new CampaignScope(appScope, {
    campaign,
    system,
    advancementDerivedStateLookup: resolveAdvancementLookup(
      options.advancementDerivedStateLookup,
      () => system,
      advancementProviders
    ),
    generateCharacterSuggestion: options.generateCharacterSuggestion
  });
}

/** Opens the campaign's session (reused or the next one) and runs its opening narration. */
export function openSessionForCampaign(
  context: StorywardenContext,
  campaign: CampaignRecord
): Promise<SessionOpened> {
  const { env, options, appScope } = context;

  return openCampaignSession({ env, options, appScope }, campaign);
}

/**
 * The onboarding handle of a campaign without a playable character. Its character operations
 * write no events, because there is no session yet.
 */
export function createCampaignOnboarding(
  context: StorywardenContext,
  campaign: CampaignRecord
): CampaignOnboarding {
  const { appScope } = context;
  const onboardingScope = createOnboardingScope(context, campaign);
  const characters = createCampaignCharacters({
    campaign: onboardingScope.campaignContext,
    transaction: appScope.transaction,
    characters: appScope.characters,
    suggest: onboardingScope.generateCharacterSuggestion,
    session: null
  });

  return {
    campaign: toCampaignInfo(campaign),
    characters,
    async startSession() {
      if (!characters.hasPlayableCharacter()) {
        return { ok: false, error: { kind: 'no_playable_character', campaignId: campaign.id } };
      }

      return { ok: true, value: await openSessionForCampaign(context, campaign) };
    }
  };
}
