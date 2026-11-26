import type { CharacterCreationDraft } from './creation-types.js';
import type { CharacterStateReconciliation } from '../character-state/projection-service.js';
import { createCharacterSchemaValidator } from './schema-validator.js';
import { exportCharacter, reloadCharacter } from './service/campaign-sheet-file.js';
import { importLibraryCharacter, persistCompletedDraft } from './service/new-character.js';
import { refreshCharacterProjection } from './service/projection-refresh.js';
import { listCharacterSummaries } from './service/summaries.js';
import type {
  CharacterServiceOptions,
  NewCharacterResult,
  ReloadCharacterResult
} from './service/types.js';

export function createCharacterService(options: CharacterServiceOptions) {
  const validator = createCharacterSchemaValidator(options.system.character.schemaPath);

  return {
    persistCompletedDraft(input: {
      campaignId: string;
      draft: CharacterCreationDraft;
    }): NewCharacterResult {
      return persistCompletedDraft(options, validator, input);
    },
    importLibraryCharacter(input: { campaignId: string; templateId: string }): NewCharacterResult {
      return importLibraryCharacter(options, validator, input);
    },
    exportCharacter(input: { campaignId: string; characterId: string }) {
      return exportCharacter(options, input);
    },
    reloadCharacter(input: { campaignId: string; characterId: string }): ReloadCharacterResult {
      return reloadCharacter(options, validator, input);
    },
    refreshCharacterProjection(input: {
      campaignId: string;
      characterId: string;
      trigger: 'runtime_collection_mutated' | 'startup';
    }): CharacterStateReconciliation {
      return refreshCharacterProjection(options, input);
    },
    listSummaries(campaignId: string) {
      return listCharacterSummaries(options, campaignId);
    }
  };
}
