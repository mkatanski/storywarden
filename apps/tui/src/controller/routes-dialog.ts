import { parsePlayMode, type Storywarden, type SystemSummary } from '@storywarden/play';
import type { ParsedCommand } from '../commands/parse-command';
import { presentUseCaseError } from '../presenters/errors';
import { CHARACTER_ONBOARDING_MESSAGE } from '../presenters/messages';
import { answer, systemReply, type RouteResult, type TuiState } from './state';

type DialogState = Extract<TuiState, { kind: 'dialog' }>;

/** `<system-id>@<version>`, checked against the installed systems so a typo is answered at once. */
async function answerSystemStep(storywarden: Storywarden, line: string): Promise<RouteResult> {
  const selected = line.trim();
  const [systemId, systemVersion, ...extra] = selected.split('@');

  if (!systemId || !systemVersion || extra.length > 0) {
    return answer('Enter the system as <system-id>@<version>.');
  }

  const system = (await storywarden.listSystems()).find(
    (entry) => entry.id === systemId && entry.version === systemVersion
  );

  if (!system) {
    return answer(presentUseCaseError({ kind: 'system_not_installed', systemId, systemVersion }));
  }

  return {
    replies: [systemReply('Campaign name?')],
    next: { kind: 'dialog', step: 'name', system }
  };
}

function answerNameStep(system: SystemSummary, line: string): RouteResult {
  const name = line.trim();

  if (!name) {
    return answer(presentUseCaseError({ kind: 'empty_campaign_name' }));
  }

  return {
    replies: [systemReply('Play mode? (solo, kids, mixed)')],
    next: { kind: 'dialog', step: 'play_mode', system, name }
  };
}

/** Creates the campaign and hands over to character onboarding; an error keeps this step. */
async function answerPlayModeStep(
  storywarden: Storywarden,
  current: { system: SystemSummary; name: string },
  line: string
): Promise<RouteResult> {
  const playMode = parsePlayMode(line);

  if (!playMode) {
    return answer('Play mode must be one of: solo, kids, mixed.');
  }

  const created = await storywarden.createCampaign({
    systemId: current.system.id,
    systemVersion: current.system.version,
    name: current.name,
    playMode
  });

  if (!created.ok) {
    return answer(presentUseCaseError(created.error));
  }

  return {
    replies: [systemReply(CHARACTER_ONBOARDING_MESSAGE)],
    next: { kind: 'onboarding', onboarding: created.value }
  };
}

/**
 * Feeds plain text to the active step of the campaign creation dialog. Returns null for a slash
 * command, so the controller routes it on.
 */
export function routeDialog(
  storywarden: Storywarden,
  state: DialogState,
  line: string,
  command: ParsedCommand | null
): RouteResult | Promise<RouteResult> | null {
  if (command) {
    return null;
  }

  switch (state.step) {
    case 'system':
      return answerSystemStep(storywarden, line);
    case 'name':
      return answerNameStep(state.system, line);
    case 'play_mode':
      return answerPlayModeStep(storywarden, state, line);
  }
}
