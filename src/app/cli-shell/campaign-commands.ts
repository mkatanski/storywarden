import path from 'node:path';
import { createCampaignServices, type CampaignServices } from '../campaign-services.js';
import { createLocalStudio } from '../studio.js';
import { beginCharacterOnboarding } from './character-onboarding.js';
import { NO_ACTIVE_CAMPAIGN_MESSAGE, renderCampaignHelp } from './messages.js';
import { attachToCampaignSession, servicesForCampaign } from './session-attachment.js';
import type { ShellContext, ShellResponse } from './types.js';
import { toErrorMessage } from '../../core/error-message.js';

type CampaignActionHandler = (
  context: ShellContext,
  rest: string[]
) => ShellResponse | Promise<ShellResponse>;

function listCampaigns({ campaigns, sessions }: ShellContext): ShellResponse {
  const rows = campaigns.list();

  return {
    output:
      rows.length === 0
        ? 'No campaigns.'
        : rows
            .map((campaign) => {
              const latestSession = sessions.listByCampaign(campaign.id).at(0);
              const latestSessionSummary = latestSession
                ? `latest-session=${latestSession.title} [${latestSession.status}]`
                : 'latest-session=none';

              return [
                `${campaign.name} (${campaign.id})`,
                `${campaign.systemModuleId}@${campaign.systemModuleVersion}`,
                `play=${campaign.playMode}`,
                latestSessionSummary
              ].join(' | ');
            })
            .join('\n')
  };
}

function startCampaignCreation({ state }: ShellContext): ShellResponse {
  if (state.attachedSession) {
    return { output: 'A session is already active.' };
  }

  if (state.onboarding) {
    return { output: 'Campaign onboarding is already in progress.' };
  }

  state.onboarding = {
    kind: 'campaign_create',
    step: 'system'
  };
  state.activeCampaignId = null;
  state.activeSessionId = null;

  return {
    output:
      'Choose a system by typing <system-id>@<version>. Start with /systems if you need a list.'
  };
}

async function resumeCampaign(context: ShellContext, rest: string[]): Promise<ShellResponse> {
  const { options, dataDir, campaigns, state } = context;

  if (state.attachedSession) {
    return { output: 'A session is already active.' };
  }

  if (state.onboarding) {
    return { output: 'Campaign onboarding is already in progress.' };
  }

  const campaignId = rest[0]?.trim();

  if (!campaignId) {
    return { output: 'Usage: /campaign resume <campaign-id>' };
  }

  let services: CampaignServices;

  try {
    services = createCampaignServices({
      dataDir,
      campaignId,
      advancementDerivedStateLookup:
        options.advancementDerivedStateLookup ??
        servicesForCampaign(campaigns, campaignId).runtimeSupport.advancementDerivedStateLookup,
      generateCharacterSuggestion: options.generateCharacterSuggestion
    });
  } catch (error) {
    const message = toErrorMessage(error);

    if (message.startsWith('Missing campaign:')) {
      return { output: `Campaign not found: ${campaignId}` };
    }

    throw error;
  }

  if (services.listPlayableCharacters().length === 0) {
    return beginCharacterOnboarding(state, {
      campaignId,
      campaignName: services.campaign.name,
      playMode: services.campaign.playMode,
      services
    });
  }

  return attachToCampaignSession(context, {
    campaignId,
    campaignName: services.campaign.name,
    playMode: services.campaign.playMode,
    preferredOpeningKind: 'new_session'
  });
}

function showCampaignStatus({ state }: ShellContext): ShellResponse {
  if (!state.activeCampaignId) {
    return { output: NO_ACTIVE_CAMPAIGN_MESSAGE };
  }

  return {
    output: [
      `Campaign: ${state.activeCampaignId}`,
      `Session: ${state.activeSessionId ?? 'none'}`
    ].join('\n')
  };
}

async function endSession({ sessions, state }: ShellContext): Promise<ShellResponse> {
  if (!state.attachedSession || !state.activeSessionId) {
    return { output: 'No active session.' };
  }

  let wrapUpOutput: string;

  try {
    wrapUpOutput = (await state.attachedSession.runSessionWrapUp()).output;
  } catch (error) {
    const message = toErrorMessage(error);
    wrapUpOutput = `GM wrap-up failed: ${message}`;
  }

  sessions.close(state.activeSessionId);
  state.activeSessionId = null;
  state.attachedSession = null;

  return {
    output: `${wrapUpOutput}\n\nSession ended.`.trim()
  };
}

async function draftCampaign(context: ShellContext, rest: string[]): Promise<ShellResponse> {
  const { env, options, dataDir, campaigns, state } = context;

  if (!state.activeCampaignId) {
    return { output: 'No active campaign. Use /campaign resume <campaign-id> first.' };
  }

  const theme = rest.join(' ').trim();

  if (!theme) {
    return { output: 'Usage: /campaign draft <theme>' };
  }

  const activeCampaign = campaigns.get(state.activeCampaignId);

  if (!activeCampaign) {
    throw new Error(`Missing campaign: ${state.activeCampaignId}`);
  }

  const studio = createLocalStudio(env, {
    campaignId: state.activeCampaignId,
    campaignName: activeCampaign.name,
    dataDir,
    generateDraft: options.generateDraft,
    playMode: activeCampaign.playMode
  });
  const result = await studio.generateCampaign({
    rootDir: path.join(dataDir, 'campaigns', state.activeCampaignId),
    theme,
    playMode: activeCampaign.playMode
  });

  return { output: `Campaign drafted: ${result.title}` };
}

const CAMPAIGN_ACTIONS = new Map<string, CampaignActionHandler>([
  ['list', listCampaigns],
  ['create', startCampaignCreation],
  ['resume', resumeCampaign],
  ['status', showCampaignStatus],
  ['end-session', endSession],
  ['draft', draftCampaign]
]);

/**
 * Routes `/campaign <action>`. An unknown action goes to the attached live session when there is
 * one, otherwise it shows the campaign help.
 */
export async function handleCampaignCommand(
  context: ShellContext,
  input: string,
  args: string[]
): Promise<ShellResponse> {
  const [action, ...rest] = args;

  if (!action) {
    return { output: renderCampaignHelp() };
  }

  const handler = CAMPAIGN_ACTIONS.get(action);

  if (handler) {
    return handler(context, rest);
  }

  if (context.state.attachedSession) {
    return context.state.attachedSession.handleInput(input);
  }

  return { output: renderCampaignHelp() };
}
