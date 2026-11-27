import { loadPinnedSystemModule } from '#system-modules/module-loader.js';
import { DEFAULT_SYSTEMS_ROOT } from '#system-modules/module-root.js';
import { createCampaignRuntime, type Storage } from '#composition/index.js';
import type { CampaignOnboarding, SessionOpened } from '../api/handles.js';
import { createCampaignCharacters } from '../characters/campaign-characters.js';
import { toCampaignInfo } from './campaign-records.js';
import { openCampaignSession } from './session-opening.js';
import { resolveAdvancementLookup } from './systems.js';
import type { CampaignRecord, StorywardenContext, StorywardenOptions } from './types.js';

/**
 * The campaign level of the shared runtime, for character work before the campaign has a session.
 * The advancement lookup defaults to the one of the campaign's pinned system.
 */
export function createOnboardingRuntime(
  storage: Storage,
  campaign: CampaignRecord,
  options: Pick<StorywardenOptions, 'advancementDerivedStateLookup' | 'generateCharacterSuggestion'>
) {
  // Resolved before the module loads, so a campaign pinned to a missing system reports
  // `Installed system not found`, as the shell did.
  const advancementDerivedStateLookup = resolveAdvancementLookup(
    options.advancementDerivedStateLookup,
    campaign
  );

  return createCampaignRuntime(storage, {
    campaign,
    system: loadPinnedSystemModule(
      DEFAULT_SYSTEMS_ROOT,
      campaign.systemModuleId,
      campaign.systemModuleVersion
    ),
    advancementDerivedStateLookup,
    generateCharacterSuggestion: options.generateCharacterSuggestion
  });
}

/** Opens the campaign's session (reused or the next one) and runs its opening narration. */
export function openSessionForCampaign(
  context: StorywardenContext,
  campaign: CampaignRecord
): Promise<SessionOpened> {
  const { env, options, dataDir, storage } = context;

  return openCampaignSession({ env, options, dataDir, sessions: storage.repos.sessions }, campaign);
}

/**
 * The onboarding handle of a campaign without a playable character. Its character operations
 * write no events, because there is no session yet.
 */
export function createCampaignOnboarding(
  context: StorywardenContext,
  campaign: CampaignRecord
): CampaignOnboarding {
  const { storage, options } = context;
  const characters = createCampaignCharacters({
    campaignId: campaign.id,
    transaction: storage.transaction,
    runtime: createOnboardingRuntime(storage, campaign, options),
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
