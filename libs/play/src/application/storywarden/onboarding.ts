import type { CampaignOnboarding } from '../api/handles.types';
import { toCampaignInfo } from '../campaign-info';
import { campaignContextOf } from '../play-contexts';
import { openCampaignSession } from './session-opening';
import type { CampaignRecord, StorywardenContext } from './storywarden.types';

/**
 * The onboarding handle of a campaign without a playable character, for character work before the
 * campaign has a session. Its character operations write no events, because there is no session
 * yet. Building it reads and writes nothing.
 */
export function createCampaignOnboarding(
  context: StorywardenContext,
  campaign: CampaignRecord
): CampaignOnboarding {
  const characters = context.characterHandles.forCampaign({
    campaign: campaignContextOf(campaign),
    suggest: context.options.generateCharacterSuggestion,
    session: null
  });

  return {
    campaign: toCampaignInfo(campaign),
    characters,
    async startSession() {
      if (!(await characters.hasPlayableCharacter())) {
        return { ok: false, error: { kind: 'no_playable_character', campaignId: campaign.id } };
      }

      return { ok: true, value: await openCampaignSession(context, campaign) };
    }
  };
}
