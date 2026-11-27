import { openCampaignSession } from '../storywarden/session-opening.js';
import type { ShellContext, ShellResponse } from './types.js';

/**
 * Opens the campaign's session (reused or the next one) and attaches it to the shell. When the
 * opening fails, the shell keeps the campaign but no session, and the error is rethrown.
 */
export async function attachToCampaignSession(
  context: ShellContext,
  campaignId: string
): Promise<ShellResponse> {
  const { campaigns, state } = context;
  const campaign = campaigns.get(campaignId);

  if (!campaign) {
    throw new Error(`Missing campaign: ${campaignId}`);
  }

  state.onboarding = null;

  try {
    const { session, opening } = await openCampaignSession(context, campaign);

    state.activeCampaignId = campaign.id;
    state.activeSessionId = session.session.id;
    state.attachedSession = session;

    return { output: opening.text };
  } catch (error) {
    state.activeCampaignId = campaign.id;
    state.activeSessionId = null;
    state.attachedSession = null;
    throw error;
  }
}
