import type { CampaignOnboarding, SessionOpened } from '../api/handles.js';
import { createCampaignCharacters } from '../characters/campaign-characters.js';
import { toCampaignInfo } from '../campaign-info.js';
import { CampaignScope } from '../scopes/index.js';
import { openCampaignSession } from './session-opening.js';
import { loadInstalledSystem, resolveAdvancementLookup } from './systems.js';
import type { CampaignRecord, StorywardenContext } from './types.js';

/**
 * The campaign scope on the facade's app scope, for character work before the campaign has a
 * session. The pinned module loads once, and the advancement lookup defaults to the one of its
 * provider.
 */
function createOnboardingScope(context: StorywardenContext, campaign: CampaignRecord) {
  const { appScope, options, advancementProviders } = context;
  // A campaign pinned to a missing system fails with `Installed system not found: <id>@<version>`.
  const system = loadInstalledSystem(options.systemsRoot, campaign, advancementProviders);

  return new CampaignScope(appScope, {
    campaign,
    system,
    advancementProviders,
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
  const { env, options, appScope, advancementProviders } = context;

  return openCampaignSession({ env, options, appScope, advancementProviders }, campaign);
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
  const characters = createCampaignCharacters({
    campaignId: campaign.id,
    transaction: appScope.transaction,
    runtime: createOnboardingScope(context, campaign).actors,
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
