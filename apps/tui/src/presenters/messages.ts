export const CHARACTER_ONBOARDING_MESSAGE =
  'Create or import the first playable character before the campaign can start. Use /character create <prompt> or /character import <template-id>.';
export const NO_ACTIVE_CAMPAIGN_MESSAGE =
  'No active campaign. Use /campaign create or /campaign resume <campaign-id>.';
export const NO_ACTIVE_SESSION_MESSAGE =
  'No active session. Use /campaign create or /campaign resume <campaign-id>.';
export const NO_SESSION_TO_END_MESSAGE =
  "No active session. To end a campaign's open session without a wrap-up, use /campaign end-session <campaign-id>.";

export function presentCampaignHelp(): string {
  return [
    'Campaign commands:',
    '/campaign list',
    '/campaign create',
    '/campaign resume <campaign-id>',
    '/campaign end-session [<campaign-id>]',
    '/campaign status',
    '/campaign draft <theme>'
  ].join('\n');
}

/** What the player can do about a campaign's session that failed to open. */
export function presentOpeningFailedHint(campaignId: string): string {
  return `If the campaign's session keeps failing to open, /campaign end-session ${campaignId} ends it without a wrap-up, and /campaign resume ${campaignId} then starts the next one.`;
}

export function presentWelcome(): string {
  return [
    'No active campaign or session.',
    'Use /systems to list installed systems.',
    'Use /campaign list to view saved campaigns.',
    'Use /campaign create to start a new campaign.',
    'Use /campaign resume <campaign-id> to reconnect.'
  ].join('\n');
}
