import type {
  CampaignDraftResult,
  CampaignSummary,
  SessionEndResult,
  SessionInfo,
  SystemSummary
} from '@storywarden/play';

export function presentSystems(systems: SystemSummary[]): string {
  if (systems.length === 0) {
    return 'No installed systems.';
  }

  return systems
    .map(
      (system) =>
        `${system.displayName} (${system.id}@${system.version}) | default=${system.defaultLocale} | locales=${system.supportedLocales.join(', ')}`
    )
    .join('\n');
}

export function presentCampaigns(campaigns: CampaignSummary[]): string {
  if (campaigns.length === 0) {
    return 'No campaigns.';
  }

  return campaigns
    .map((campaign) => {
      const latestSessionSummary = campaign.latestSession
        ? `latest-session=${campaign.latestSession.title} [${campaign.latestSession.status}]`
        : 'latest-session=none';

      return [
        `${campaign.name} (${campaign.id})`,
        `${campaign.systemModuleId}@${campaign.systemModuleVersion}`,
        `play=${campaign.playMode}`,
        latestSessionSummary
      ].join(' | ');
    })
    .join('\n');
}

export function presentCampaignStatus(campaignId: string, sessionId: string | null): string {
  return [`Campaign: ${campaignId}`, `Session: ${sessionId ?? 'none'}`].join('\n');
}

export function presentSessionEnd(result: SessionEndResult): {
  gm: string | null;
  system: string;
} {
  if (result.kind === 'wrapped_up') {
    const wrapUp = result.wrapUp.text;

    return { gm: wrapUp.trim() === '' ? null : wrapUp, system: 'Session ended.' };
  }

  if (result.kind === 'already_ended') {
    return { gm: null, system: 'Session ended.' };
  }

  return { gm: null, system: `GM wrap-up failed: ${result.message}\n\nSession ended.` };
}

/** A campaign's open session that ended at once, with no GM wrap-up. */
export function presentSessionEndedWithoutWrapUp(session: SessionInfo): string {
  return `${session.title} ended without a wrap-up.`;
}

export function presentCampaignDrafted(result: CampaignDraftResult): string {
  return `Campaign drafted: ${result.title}`;
}
