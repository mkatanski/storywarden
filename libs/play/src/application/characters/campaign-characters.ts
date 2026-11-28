import { Injectable } from '@nestjs/common';
import {
  CharacterCreationService,
  CharacterReconciliationRecorder,
  CharacterScope,
  CharacterService,
  CreationStepHasNoOptionsError,
  type CharacterCreationDraft,
  type CharacterStateReconciliation,
  type SuggestCharacterCreation
} from '@storywarden/characters';
import { EventLogRepository } from '@storywarden/audit';
import { TransactionRunner } from '@storywarden/core/database';
import type { CampaignContext, SessionContext } from '@storywarden/shared/domain';
import type { CampaignCharacters } from '../api/handles.types';
import type { CharacterDraftView } from '../api/views.types';
import { commitCharacterReconciliation } from './character-persistence';

/** The campaign whose characters a handle works on, and the session it records its events in. */
export type CampaignCharactersInput = {
  campaign: CampaignContext;
  /** Asks for a new draft's opening; without it a draft starts at the first step. */
  suggest: SuggestCharacterCreation | undefined;
  /**
   * The session every write records its events in, with the turn in progress at the moment of
   * each write; `null` before the campaign's first session.
   */
  session: SessionContext | null;
};

function toDraftView(draft: CharacterCreationDraft): CharacterDraftView {
  return {
    draftId: draft.draftId,
    currentStepId: draft.currentStepId,
    nextPrompt: draft.nextPrompt
  };
}

/**
 * Hands out the character operations of a campaign. With a session, every write records its audit
 * events; without one (before the first session) nothing is written to the event log.
 */
@Injectable()
export class CharacterHandles {
  constructor(
    private readonly transaction: TransactionRunner,
    private readonly characterService: CharacterService,
    private readonly creationService: CharacterCreationService,
    private readonly characterScope: CharacterScope,
    private readonly reconciliationRecorder: CharacterReconciliationRecorder,
    private readonly eventLog: EventLogRepository
  ) {}

  /** The `CampaignCharacters` handle of one campaign; it keeps the campaign's active draft. */
  forCampaign({ campaign, suggest, session }: CampaignCharactersInput): CampaignCharacters {
    const {
      transaction,
      characterService,
      creationService,
      characterScope,
      reconciliationRecorder,
      eventLog
    } = this;
    let activeDraft: CharacterCreationDraft | null = null;

    const appendEvent = (kind: string, payload: Record<string, unknown>) => {
      if (session) {
        eventLog.append(session.sessionId, kind, payload);
      }
    };

    const reconciled = (characterId: string, reconciliation: CharacterStateReconciliation) => {
      if (session) {
        reconciliationRecorder.record(session, { characterId, reconciliation });
      }
    };

    const persistDraft = (draft: CharacterCreationDraft) =>
      commitCharacterReconciliation(
        transaction,
        () => characterService.persistCompletedDraft(campaign, { draft }),
        ({ characterId, reconciliation }) => {
          appendEvent('character_created', {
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
            appendEvent('character_imported', {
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
        appendEvent('character_creation_started', {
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
        appendEvent('character_exported', {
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
            appendEvent('character_reloaded', {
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
}
