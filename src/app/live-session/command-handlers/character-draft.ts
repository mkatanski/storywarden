import { toErrorMessage } from '../../../core/error-message.js';
import type { CampaignRuntime } from '../../../runtime/index.js';
import type { LiveSessionState, SessionInputResult } from '../types.js';
import {
  persistCompletedCharacterDraft,
  type CharacterPersistenceDeps
} from './character-persistence.js';

export type CharacterDraftCommandDeps = CharacterPersistenceDeps & {
  creationService: CampaignRuntime['creationService'];
  state: LiveSessionState;
};

/** `/character create <prompt>`: starts a prompt-assisted creation draft. */
export async function startCharacterDraft(
  deps: CharacterDraftCommandDeps,
  rest: string[]
): Promise<SessionInputResult> {
  const { sessionId, eventLog, creationService, state } = deps;
  const seedPrompt = rest.join(' ').trim();

  if (!seedPrompt) {
    return { output: 'Usage: /character create <prompt>' };
  }

  state.activeCharacterDraft = await creationService.startDraft({ seedPrompt });
  eventLog.append(sessionId, 'character_creation_started', {
    currentStepId: state.activeCharacterDraft.currentStepId,
    draftId: state.activeCharacterDraft.draftId
  });

  return {
    output: state.activeCharacterDraft.nextPrompt ?? 'Character draft started.'
  };
}

/**
 * `/character choose <option-id>`: applies an option (or a free value, for steps without options)
 * to the active draft, and persists the character once the draft has no step left.
 */
export async function chooseCharacterDraftOption(
  deps: CharacterDraftCommandDeps,
  rest: string[]
): Promise<SessionInputResult> {
  const { creationService, state } = deps;
  const selection = rest.join(' ').trim();

  if (!state.activeCharacterDraft || !state.activeCharacterDraft.currentStepId) {
    return { output: 'No active character draft.' };
  }

  if (!selection) {
    return { output: 'Usage: /character choose <option-id>' };
  }

  const currentStepId = state.activeCharacterDraft.currentStepId;

  try {
    state.activeCharacterDraft = await Promise.resolve(
      creationService.applyChoice({
        draft: state.activeCharacterDraft,
        stepId: currentStepId,
        optionId: selection
      })
    );
  } catch (error) {
    const message = toErrorMessage(error);

    if (!message.includes('does not support options')) {
      throw error;
    }

    state.activeCharacterDraft = creationService.applyValue({
      draft: state.activeCharacterDraft,
      stepId: currentStepId,
      value: selection
    });
  }

  const completedDraft = state.activeCharacterDraft;
  const nextPrompt = completedDraft.nextPrompt;

  if (!completedDraft.currentStepId) {
    const characterId = persistCompletedCharacterDraft(deps, completedDraft);
    state.activeCharacterDraft = null;

    return {
      output: `Character draft completed: ${characterId}`
    };
  }

  return {
    output: nextPrompt ?? 'Character draft completed.'
  };
}
