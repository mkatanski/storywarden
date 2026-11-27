import type {
  CampaignNotFound,
  EmptyCampaignName,
  NoActiveDraft,
  NoPlayableCharacter,
  SystemNotInstalled
} from '#use-cases/index.js';
import { CHARACTER_ONBOARDING_MESSAGE } from './messages.js';

type PresentableUseCaseError =
  SystemNotInstalled | EmptyCampaignName | CampaignNotFound | NoPlayableCharacter | NoActiveDraft;

export function presentUseCaseError(error: PresentableUseCaseError): string {
  switch (error.kind) {
    case 'system_not_installed':
      return `Installed system not found: ${error.systemId}@${error.systemVersion}. Use /systems to list installed systems.`;
    case 'empty_campaign_name':
      return 'Campaign name cannot be empty.';
    case 'campaign_not_found':
      return `Campaign not found: ${error.campaignId}`;
    case 'no_playable_character':
      return CHARACTER_ONBOARDING_MESSAGE;
    case 'no_active_draft':
      return 'No active character draft.';
  }
}

export function presentNoCharacters(action: 'export' | 'reload'): string {
  return `No characters to ${action}.`;
}
