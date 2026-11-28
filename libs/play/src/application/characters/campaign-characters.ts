import {
  CreationStepHasNoOptionsError,
  type CharacterCreationDraft,
  type CharactersCampaignContext,
  type CharacterStateReconciliation,
  type SuggestCharacterCreation
} from '@storywarden/characters';
import type { EventLogRepository } from '@storywarden/audit';
import type { TransactionRunner } from '@storywarden/core/database';
import type { SessionContext } from '@storywarden/shared/domain';
import type { CampaignCharacters } from '../api/handles.types';
import type { CharacterDraftView } from '../api/views.types';
import type { CharacterProviders } from '../scopes';
import { commitCharacterReconciliation } from './character-persistence';

/** The session character operations record their events in. */
export type CharacterSession = {
  /** The session, with the turn in progress at the moment of each write. */
  context: () => SessionContext;
  eventLog: EventLogRepository;
};

export type CampaignCharactersDeps = {
  campaign: CharactersCampaignContext;
  transaction: TransactionRunner;
  /** The characters, character creation and character scope, and the reconciliation recorder. */
  characters: Pick<
    CharacterProviders,
    'characterService' | 'creationService' | 'characterScope' | 'reconciliationRecorder'
  >;
  /** Asks for a new draft's opening; without it a draft starts at the first step. */
  suggest: SuggestCharacterCreation | undefined;
  session: CharacterSession | null;
};

function toDraftView(draft: CharacterCreationDraft): CharacterDraftView {
  return {
    draftId: draft.draftId,
    currentStepId: draft.currentStepId,
    nextPrompt: draft.nextPrompt
  };
}

/**
 * The character operations of one campaign. With a session, every write records its audit events;
 * without one (before the first session) nothing is written to the event log.
 */
export function createCampaignCharacters(deps: CampaignCharactersDeps): CampaignCharacters {
  const { campaign, transaction, suggest, session } = deps;
  const { characterService, creationService, characterScope, reconciliationRecorder } =
    deps.characters;
  let activeDraft: CharacterCreationDraft | null = null;

  const reconciled = (characterId: string, reconciliation: CharacterStateReconciliation) => {
    if (session) {
      reconciliationRecorder.record(session.context(), { characterId, reconciliation });
    }
  };

  const persistDraft = (draft: CharacterCreationDraft) =>
    commitCharacterReconciliation(
      transaction,
      () => characterService.persistCompletedDraft(campaign, { draft }),
      ({ characterId, reconciliation }) => {
        session?.eventLog.append(session.context().sessionId, 'character_created', {
          characterId,
          draftId: draft.draftId
        });
        reconciled(characterId, reconciliation);
      }
    ).characterId;

  const applyStep = async (draft: CharacterCreationDraft, stepId: string, selection: string) => {
    try {
      return await Promise.resolve(
        creationService.applyChoice(campaign, { draft, stepId, optionId: selection })
      );
    } catch (error) {
      if (!(error instanceof CreationStepHasNoOptionsError)) {
        throw error;
      }

      return creationService.applyValue(campaign, { draft, stepId, value: selection });
    }
  };

  return {
    list: () => characterScope.listSummaries(campaign),
    hasPlayableCharacter: () => characterScope.listPlayableSummaries(campaign).length > 0,
    activeDraft: () => (activeDraft ? toDraftView(activeDraft) : null),
    importTemplate: (templateId) => {
      const { characterId } = commitCharacterReconciliation(
        transaction,
        () => characterService.importLibraryCharacter(campaign, { templateId }),
        ({ characterId, reconciliation }) => {
          session?.eventLog.append(session.context().sessionId, 'character_imported', {
            characterId,
            templateId
          });
          reconciled(characterId, reconciliation);
        }
      );

      return { characterId };
    },
    startDraft: async (seedPrompt) => {
      const draft = await creationService.startDraft(campaign, { seedPrompt, suggest });
      activeDraft = draft;
      session?.eventLog.append(session.context().sessionId, 'character_creation_started', {
        currentStepId: draft.currentStepId,
        draftId: draft.draftId
      });

      return toDraftView(draft);
    },
    choose: async (selection) => {
      const stepId = activeDraft?.currentStepId;

      if (!activeDraft || !stepId) {
        return { ok: false, error: { kind: 'no_active_draft' } };
      }

      const next = await applyStep(activeDraft, stepId, selection);

      if (next.currentStepId) {
        activeDraft = next;

        return { ok: true, value: { status: 'continued', draft: toDraftView(next) } };
      }

      const characterId = persistDraft(next);
      activeDraft = null;

      return { ok: true, value: { status: 'completed', characterId } };
    },
    exportFirst: () => {
      const characterId = characterScope.list(campaign)[0]?.id;

      if (!characterId) {
        return { ok: false, error: { kind: 'no_characters' } };
      }

      const { filePath } = characterService.exportCharacter(campaign, { characterId });
      session?.eventLog.append(session.context().sessionId, 'character_exported', {
        characterId,
        filePath
      });

      return { ok: true, value: { characterId, filePath } };
    },
    reloadFirst: () => {
      const characterId = characterScope.list(campaign)[0]?.id;

      if (!characterId) {
        return { ok: false, error: { kind: 'no_characters' } };
      }

      commitCharacterReconciliation(
        transaction,
        () => ({ characterId, ...characterService.reloadCharacter(campaign, { characterId }) }),
        ({ reconciliation }) => {
          session?.eventLog.append(session.context().sessionId, 'character_reloaded', {
            characterId
          });
          reconciled(characterId, reconciliation);
        }
      );
      const displayName =
        characterScope.listSummaries(campaign).find((summary) => summary.id === characterId)
          ?.displayName ?? characterId;

      return { ok: true, value: { characterId, displayName } };
    }
  };
}
