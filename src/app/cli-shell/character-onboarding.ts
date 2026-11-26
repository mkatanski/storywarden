import type { CampaignServices } from '../campaign-services.js';
import { CHARACTER_ONBOARDING_MESSAGE } from './messages.js';
import { attachToCampaignSession } from './session-attachment.js';
import type {
  CharacterDraft,
  CharacterStepShellState,
  ShellContext,
  ShellResponse,
  ShellState
} from './types.js';
import { toErrorMessage } from '../../core/error-message.js';
import type { PlayMode } from '../../core/types.js';
import type { ParsedCommand } from '../../terminal/commands.js';

export type CharacterCommandDeps = {
  state: ShellState;
  finishOnboardingIfReady: () => Promise<ShellResponse | null>;
};

type CharacterStepDeps = Omit<CharacterCommandDeps, 'state'> & {
  state: CharacterStepShellState;
};

type CharacterActionHandler = (deps: CharacterStepDeps, rest: string[]) => Promise<ShellResponse>;

function isCharacterStep(state: ShellState): state is CharacterStepShellState {
  return state.onboarding?.step === 'character';
}

/** Parks the shell on the campaign until it has a playable character; no session is attached. */
export function beginCharacterOnboarding(
  state: ShellState,
  input: {
    campaignId: string;
    campaignName: string;
    playMode: PlayMode;
    services: CampaignServices;
  }
) {
  state.onboarding = {
    kind: 'campaign_create',
    step: 'character',
    campaignId: input.campaignId,
    campaignName: input.campaignName,
    playMode: input.playMode,
    services: input.services,
    activeDraft: null
  };
  state.activeCampaignId = input.campaignId;
  state.activeSessionId = null;
  state.attachedSession = null;

  return { output: CHARACTER_ONBOARDING_MESSAGE };
}

/** Starts the first session once character onboarding has produced a playable character. */
export async function finishOnboardingIfReady(context: ShellContext) {
  const { onboarding } = context.state;

  if (!onboarding || onboarding.step !== 'character') {
    return null;
  }

  if (onboarding.services.listPlayableCharacters().length === 0) {
    return null;
  }

  return attachToCampaignSession(context, {
    campaignId: onboarding.campaignId,
    campaignName: onboarding.campaignName,
    playMode: onboarding.playMode,
    preferredOpeningKind: 'new_session'
  });
}

async function importCharacter(
  { state, finishOnboardingIfReady }: CharacterStepDeps,
  rest: string[]
): Promise<ShellResponse> {
  const templateId = rest.join(' ').trim();

  if (!templateId) {
    return { output: 'Usage: /character import <template-id>' };
  }

  state.onboarding.services.characterService.importLibraryCharacter({
    campaignId: state.onboarding.campaignId,
    templateId
  });

  return (await finishOnboardingIfReady()) ?? { output: 'Character imported.' };
}

async function createCharacterDraft(
  { state }: CharacterStepDeps,
  rest: string[]
): Promise<ShellResponse> {
  const seedPrompt = rest.join(' ').trim();

  if (!seedPrompt) {
    return { output: 'Usage: /character create <prompt>' };
  }

  const activeDraft = await state.onboarding.services.creationService.startDraft({
    seedPrompt
  });

  state.onboarding = {
    ...state.onboarding,
    activeDraft
  };

  return {
    output: activeDraft.nextPrompt ?? 'Character draft started.'
  };
}

async function chooseCharacterOption(
  { state, finishOnboardingIfReady }: CharacterStepDeps,
  rest: string[]
): Promise<ShellResponse> {
  const selection = rest.join(' ').trim();

  if (!state.onboarding.activeDraft || !state.onboarding.activeDraft.currentStepId) {
    return { output: 'No active character draft.' };
  }

  if (!selection) {
    return { output: 'Usage: /character choose <option-id>' };
  }

  const stepId = state.onboarding.activeDraft.currentStepId;
  let activeDraft: CharacterDraft;

  try {
    activeDraft = await Promise.resolve(
      state.onboarding.services.creationService.applyChoice({
        draft: state.onboarding.activeDraft,
        stepId,
        optionId: selection
      })
    );
  } catch (error) {
    const message = toErrorMessage(error);

    if (!message.includes('does not support options')) {
      throw error;
    }

    activeDraft = state.onboarding.services.creationService.applyValue({
      draft: state.onboarding.activeDraft,
      stepId,
      value: selection
    });
  }

  if (!activeDraft.currentStepId) {
    state.onboarding.services.characterService.persistCompletedDraft({
      campaignId: state.onboarding.campaignId,
      draft: activeDraft
    });
    state.onboarding = {
      ...state.onboarding,
      activeDraft: null
    };

    return (await finishOnboardingIfReady()) ?? { output: 'Character draft completed.' };
  }

  state.onboarding = {
    ...state.onboarding,
    activeDraft
  };

  return {
    output: activeDraft.nextPrompt ?? 'Character draft continued.'
  };
}

const CHARACTER_ACTIONS = new Map<string, CharacterActionHandler>([
  ['import', importCharacter],
  ['create', createCharacterDraft],
  ['choose', chooseCharacterOption]
]);

/** Routes `/character <import|create|choose>` while onboarding waits for the first character. */
export async function handleOnboardingCharacterCommand(
  deps: CharacterCommandDeps,
  command: ParsedCommand
): Promise<ShellResponse | null> {
  const { state } = deps;

  if (!isCharacterStep(state)) {
    return null;
  }

  if (command.name !== 'character') {
    return null;
  }

  const [action, ...rest] = command.args;
  const handler = CHARACTER_ACTIONS.get(action);

  if (!handler) {
    return { output: 'Usage: /character <import|create|choose>' };
  }

  return handler({ ...deps, state }, rest);
}
