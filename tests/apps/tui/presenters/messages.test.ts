import { describe, expect, it } from 'vitest';
import {
  CHARACTER_ONBOARDING_MESSAGE,
  NO_ACTIVE_CAMPAIGN_MESSAGE,
  NO_ACTIVE_SESSION_MESSAGE,
  presentCampaignHelp,
  presentWelcome
} from '#apps/tui/presenters/messages.js';

describe('messages', () => {
  it('keeps the constants verbatim', () => {
    expect(CHARACTER_ONBOARDING_MESSAGE).toBe(
      'Create or import the first playable character before the campaign can start. Use /character create <prompt> or /character import <template-id>.'
    );
    expect(NO_ACTIVE_CAMPAIGN_MESSAGE).toBe(
      'No active campaign. Use /campaign create or /campaign resume <campaign-id>.'
    );
    expect(NO_ACTIVE_SESSION_MESSAGE).toBe(
      'No active session. Use /campaign create or /campaign resume <campaign-id>.'
    );
  });

  it('renders the campaign help', () => {
    expect(presentCampaignHelp()).toBe(
      [
        'Campaign commands:',
        '/campaign list',
        '/campaign create',
        '/campaign resume <campaign-id>',
        '/campaign end-session',
        '/campaign status',
        '/campaign draft <theme>'
      ].join('\n')
    );
  });

  it('renders the welcome message', () => {
    expect(presentWelcome()).toBe(
      [
        'No active campaign or session.',
        'Use /systems to list installed systems.',
        'Use /campaign list to view saved campaigns.',
        'Use /campaign create to start a new campaign.',
        'Use /campaign resume <campaign-id> to reconnect.'
      ].join('\n')
    );
  });
});
