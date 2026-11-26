import type { CharacterCreationDraft } from '../../../characters/creation-types.js';
import type { CampaignRuntime, Storage } from '../../../runtime/index.js';
import type { ToolContext } from '../../../tools/context.js';
import { appendCharacterStateReconciledEvent } from '../../../tools/support/runtime-events.js';

export type CharacterPersistenceDeps = {
  campaignId: string;
  sessionId: string;
  eventLog: Storage['eventLog'];
  transaction: Storage['transaction'];
  toolContext: ToolContext;
  characterService: CampaignRuntime['characterService'];
};

/** Runs a character write and its audit events in one transaction, so a failed append rolls back. */
export function commitCharacterReconciliation<
  T extends { characterId: string; reconciliation: unknown }
>(transaction: Storage['transaction'], work: () => T, appendEvents: (result: T) => void) {
  return transaction(() => {
    const result = work();
    appendEvents(result);
    return result;
  });
}

/** Persists a finished creation draft as a campaign character and records its creation events. */
export function persistCompletedCharacterDraft(
  deps: CharacterPersistenceDeps,
  draft: CharacterCreationDraft
) {
  const { campaignId, sessionId, eventLog, toolContext, characterService } = deps;
  const { characterId } = commitCharacterReconciliation(
    deps.transaction,
    () =>
      characterService.persistCompletedDraft({
        campaignId,
        draft
      }),
    ({ characterId, reconciliation }) => {
      eventLog.append(sessionId, 'character_created', {
        characterId,
        draftId: draft.draftId
      });
      appendCharacterStateReconciledEvent(toolContext, {
        characterId,
        reconciliation
      });
    }
  );

  return characterId;
}
