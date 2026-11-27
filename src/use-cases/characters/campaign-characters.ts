import {
  CreationStepHasNoOptionsError,
  type ActorsCampaignModule,
  type CharacterCreationDraft,
  type CharacterStateReconciliation
} from '#domains/actors/index.js';
import type { EventLog } from '#domains/audit/index.js';
import type { TransactionRunner } from '#infra/db/database.js';
import type { ToolContext } from '#tools/context.js';
import { appendCharacterStateReconciledEvent } from '#tools/support/runtime-events.js';
import type { CampaignCharacters } from '../api/handles.js';
import type { CharacterDraftView } from '../api/views.js';
import { commitCharacterReconciliation } from './character-persistence.js';

export type CharacterSessionContext = {
  sessionId: string;
  eventLog: EventLog;
  toolContext: ToolContext;
};

export type CampaignCharactersDeps = {
  campaignId: string;
  transaction: TransactionRunner;
  /** The campaign's actors module: its characters, character creation and character scope. */
  runtime: Pick<ActorsCampaignModule, 'characterService' | 'creationService' | 'characterScope'>;
  session: CharacterSessionContext | null;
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
  const { campaignId, transaction, session } = deps;
  const { characterService, creationService, characterScope } = deps.runtime;
  let activeDraft: CharacterCreationDraft | null = null;

  const reconciled = (characterId: string, reconciliation: CharacterStateReconciliation) => {
    if (session) {
      appendCharacterStateReconciledEvent(session.toolContext, {
        characterId,
        reconciliation
      });
    }
  };

  const persistDraft = (draft: CharacterCreationDraft) =>
    commitCharacterReconciliation(
      transaction,
      () => characterService.persistCompletedDraft({ campaignId, draft }),
      ({ characterId, reconciliation }) => {
        session?.eventLog.append(session.sessionId, 'character_created', {
          characterId,
          draftId: draft.draftId
        });
        reconciled(characterId, reconciliation);
      }
    ).characterId;

  const applyStep = async (draft: CharacterCreationDraft, stepId: string, selection: string) => {
    try {
      return await Promise.resolve(
        creationService.applyChoice({ draft, stepId, optionId: selection })
      );
    } catch (error) {
      if (!(error instanceof CreationStepHasNoOptionsError)) {
        throw error;
      }

      return creationService.applyValue({ draft, stepId, value: selection });
    }
  };

  return {
    list: () => characterScope.listSummaries(),
    hasPlayableCharacter: () => characterScope.listPlayableSummaries().length > 0,
    activeDraft: () => (activeDraft ? toDraftView(activeDraft) : null),
    importTemplate: (templateId) => {
      const { characterId } = commitCharacterReconciliation(
        transaction,
        () => characterService.importLibraryCharacter({ campaignId, templateId }),
        ({ characterId, reconciliation }) => {
          session?.eventLog.append(session.sessionId, 'character_imported', {
            characterId,
            templateId
          });
          reconciled(characterId, reconciliation);
        }
      );

      return { characterId };
    },
    startDraft: async (seedPrompt) => {
      const draft = await creationService.startDraft({ seedPrompt });
      activeDraft = draft;
      session?.eventLog.append(session.sessionId, 'character_creation_started', {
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
      const characterId = characterScope.list()[0]?.id;

      if (!characterId) {
        return { ok: false, error: { kind: 'no_characters' } };
      }

      const { filePath } = characterService.exportCharacter({ campaignId, characterId });
      session?.eventLog.append(session.sessionId, 'character_exported', { characterId, filePath });

      return { ok: true, value: { characterId, filePath } };
    },
    reloadFirst: () => {
      const characterId = characterScope.list()[0]?.id;

      if (!characterId) {
        return { ok: false, error: { kind: 'no_characters' } };
      }

      commitCharacterReconciliation(
        transaction,
        () => ({ characterId, ...characterService.reloadCharacter({ campaignId, characterId }) }),
        ({ reconciliation }) => {
          session?.eventLog.append(session.sessionId, 'character_reloaded', { characterId });
          reconciled(characterId, reconciliation);
        }
      );
      const displayName =
        characterScope.listSummaries().find((summary) => summary.id === characterId)?.displayName ??
        characterId;

      return { ok: true, value: { characterId, displayName } };
    }
  };
}
