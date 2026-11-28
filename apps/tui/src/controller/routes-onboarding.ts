import type {
  CampaignOnboarding,
  NoPlayableCharacter,
  SessionOpened,
  UseCaseResult
} from '@storywarden/play';
import type { ParsedCommand } from '../commands/parse-command';
import { presentUseCaseError } from '../presenters/errors';
import { CHARACTER_ONBOARDING_MESSAGE } from '../presenters/messages';
import { ONBOARDING_CHARACTER_ACTIONS, ONBOARDING_CHARACTER_USAGE } from './character-actions';
import { answer, errorReply, gmReply, systemReply, type RouteResult } from './state';

/**
 * Starts the first session once a character operation produced a playable character. The
 * character reply comes first, then the opening. A failed opening returns the TUI to idle.
 */
async function startSessionIfReady(
  onboarding: CampaignOnboarding,
  characterReply: string
): Promise<RouteResult> {
  if (!(await onboarding.characters.hasPlayableCharacter())) {
    return answer(characterReply);
  }

  let started: UseCaseResult<SessionOpened, NoPlayableCharacter>;

  try {
    started = await onboarding.startSession();
  } catch (error) {
    return {
      replies: [systemReply(characterReply), errorReply(error)],
      next: { kind: 'idle' }
    };
  }

  if (!started.ok) {
    return {
      replies: [systemReply(characterReply), systemReply(presentUseCaseError(started.error))]
    };
  }

  return {
    replies: [systemReply(characterReply), gmReply(started.value.opening.text)],
    next: { kind: 'session', session: started.value.session }
  };
}

/**
 * Character onboarding: `/character import|create|choose`, and a hint for plain text. Returns
 * null for any other slash command, so the controller routes it on.
 */
export async function routeOnboarding(
  onboarding: CampaignOnboarding,
  command: ParsedCommand | null
): Promise<RouteResult | null> {
  if (!command) {
    return answer(
      onboarding.characters.activeDraft()
        ? 'Use /character choose <value> to continue the active character draft.'
        : CHARACTER_ONBOARDING_MESSAGE
    );
  }

  if (command.name !== 'character') {
    return null;
  }

  const [action, ...rest] = command.args;
  const runAction = ONBOARDING_CHARACTER_ACTIONS.get(action);

  if (!runAction) {
    return answer(ONBOARDING_CHARACTER_USAGE);
  }

  return startSessionIfReady(onboarding, await runAction(onboarding.characters, rest));
}
