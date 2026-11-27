export const CHARACTER_ONBOARDING_MESSAGE =
  'Create or import the first playable character before the campaign can start. Use /character create <prompt> or /character import <template-id>.';
export const NO_ACTIVE_CAMPAIGN_MESSAGE =
  'No active campaign. Use /campaign create or /campaign resume <campaign-id>.';
export const NO_ACTIVE_SESSION_MESSAGE =
  'No active session. Use /campaign create or /campaign resume <campaign-id>.';

export function presentCampaignHelp(): string {
  return [
    'Campaign commands:',
    '/campaign list',
    '/campaign create',
    '/campaign resume <campaign-id>',
    '/campaign end-session',
    '/campaign status',
    '/campaign draft <theme>'
  ].join('\n');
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
