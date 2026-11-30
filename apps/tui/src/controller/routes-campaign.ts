import type {
  CampaignNotFound,
  ResumeOutcome,
  SessionHandle,
  Storywarden,
  UseCaseResult
} from '@storywarden/play';
import {
  presentCampaignDrafted,
  presentCampaigns,
  presentCampaignStatus,
  presentSessionEnd,
  presentSessionEndedWithoutWrapUp
} from '../presenters/campaigns';
import { presentUseCaseError } from '../presenters/errors';
import {
  CHARACTER_ONBOARDING_MESSAGE,
  NO_ACTIVE_CAMPAIGN_MESSAGE,
  NO_SESSION_TO_END_MESSAGE,
  presentCampaignHelp,
  presentOpeningFailedHint
} from '../presenters/messages';
import { answer, errorReply, gmReply, systemReply, type RouteResult, type TuiState } from './state';

type CampaignAction = (
  storywarden: Storywarden,
  state: TuiState,
  rest: string[]
) => RouteResult | Promise<RouteResult>;

/** Only one onboarding or session at a time; the dialog steps count as onboarding. */
function busyMessage(state: TuiState): string | null {
  switch (state.kind) {
    case 'idle':
      return null;
    case 'session':
      return 'A session is already active.';
    case 'dialog':
    case 'onboarding':
      return 'Campaign onboarding is already in progress.';
  }
}

/** `/campaign list` */
async function list(storywarden: Storywarden): Promise<RouteResult> {
  return answer(presentCampaigns(await storywarden.listCampaigns()));
}

/** `/campaign create`: opens the dialog at its system step. */
function create(_storywarden: Storywarden, state: TuiState): RouteResult {
  const busy = busyMessage(state);

  if (busy) {
    return answer(busy);
  }

  return {
    replies: [
      systemReply(
        'Choose a system by typing <system-id>@<version>. Start with /systems if you need a list.'
      )
    ],
    next: { kind: 'dialog', step: 'system' }
  };
}

/**
 * `/campaign resume <campaign-id>`: onboarding when there is no playable character yet. A session
 * that fails to open stays open, so the error comes with the command that ends one that keeps
 * failing.
 */
async function resume(
  storywarden: Storywarden,
  state: TuiState,
  rest: string[]
): Promise<RouteResult> {
  const busy = busyMessage(state);

  if (busy) {
    return answer(busy);
  }

  const campaignId = rest[0]?.trim();

  if (!campaignId) {
    return answer('Usage: /campaign resume <campaign-id>');
  }

  let resumed: UseCaseResult<ResumeOutcome, CampaignNotFound>;

  try {
    resumed = await storywarden.resumeCampaign(campaignId);
  } catch (error) {
    return { replies: [errorReply(error), systemReply(presentOpeningFailedHint(campaignId))] };
  }

  if (!resumed.ok) {
    return answer(presentUseCaseError(resumed.error));
  }

  if (resumed.value.kind === 'onboarding') {
    return {
      replies: [systemReply(CHARACTER_ONBOARDING_MESSAGE)],
      next: { kind: 'onboarding', onboarding: resumed.value.onboarding }
    };
  }

  return {
    replies: [gmReply(resumed.value.opening.text)],
    next: { kind: 'session', session: resumed.value.session }
  };
}

/** `/campaign status`, read from the active handle. */
function status(_storywarden: Storywarden, state: TuiState): RouteResult {
  switch (state.kind) {
    case 'session':
      return answer(presentCampaignStatus(state.session.campaign.id, state.session.session.id));
    case 'onboarding':
      return answer(presentCampaignStatus(state.onboarding.campaign.id, null));
    case 'idle':
    case 'dialog':
      return answer(NO_ACTIVE_CAMPAIGN_MESSAGE);
  }
}

/** The campaign whose session `/campaign end-session` ends: the one named, or the active one. */
function campaignToEnd(state: TuiState, named: string | undefined): string | null {
  if (named) {
    return named;
  }

  switch (state.kind) {
    case 'session':
      return state.session.campaign.id;
    case 'onboarding':
      return state.onboarding.campaign.id;
    case 'idle':
    case 'dialog':
      return null;
  }
}

/** The live session's wrap-up, then `Session ended.`; the TUI returns to idle. */
async function wrapUp(session: SessionHandle): Promise<RouteResult> {
  const ended = presentSessionEnd(await session.end());

  return {
    replies:
      ended.gm === null
        ? [systemReply(ended.system)]
        : [gmReply(ended.gm), systemReply(ended.system)],
    next: { kind: 'idle' }
  };
}

/**
 * `/campaign end-session [<campaign-id>]`, for the active campaign or the one the id names. The live
 * session ends with the GM's wrap-up (`wrapUp`). A campaign's open session that no live session of
 * the TUI plays, such as one that keeps failing to open, ends at once, without a wrap-up, and the
 * TUI stays where it is.
 */
async function endSession(
  storywarden: Storywarden,
  state: TuiState,
  rest: string[]
): Promise<RouteResult> {
  const campaignId = campaignToEnd(state, rest[0]?.trim());

  if (!campaignId) {
    return answer(NO_SESSION_TO_END_MESSAGE);
  }

  if (state.kind === 'session' && state.session.campaign.id === campaignId) {
    return wrapUp(state.session);
  }

  const ended = await storywarden.endSessionWithoutWrapUp(campaignId);

  return answer(
    ended.ok ? presentSessionEndedWithoutWrapUp(ended.value) : presentUseCaseError(ended.error)
  );
}

/** `/campaign draft <theme>`, only during a session. */
async function draft(
  _storywarden: Storywarden,
  state: TuiState,
  rest: string[]
): Promise<RouteResult> {
  if (state.kind === 'onboarding') {
    return answer('No active session.');
  }

  if (state.kind !== 'session') {
    return answer('No active campaign. Use /campaign resume <campaign-id> first.');
  }

  const theme = rest.join(' ').trim();

  if (!theme) {
    return answer('Usage: /campaign draft <theme>');
  }

  return answer(presentCampaignDrafted(await state.session.draftCampaign(theme)));
}

const CAMPAIGN_ACTIONS: ReadonlyMap<string, CampaignAction> = new Map<string, CampaignAction>([
  ['list', list],
  ['create', create],
  ['resume', resume],
  ['status', status],
  ['end-session', endSession],
  ['draft', draft]
]);

/** `/campaign <action> ...`. No action, or an unknown one, shows the campaign help. */
export function routeCampaign(
  storywarden: Storywarden,
  state: TuiState,
  args: string[]
): RouteResult | Promise<RouteResult> {
  const [action, ...rest] = args;
  const runAction = CAMPAIGN_ACTIONS.get(action);

  return runAction ? runAction(storywarden, state, rest) : answer(presentCampaignHelp());
}
