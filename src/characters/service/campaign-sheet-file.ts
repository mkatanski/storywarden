import { buildCampaignCharacterPath, readYamlFile, writeYamlFile } from '../files.js';
import { mergeCharacterSummaryIntoDerivedCache, summarizeModuleSheet } from '../summary.js';
import { compileDerivedStateIfEnabled } from './derived-state.js';
import type {
  CharacterSchemaValidator,
  CharacterServiceOptions,
  ReloadCharacterResult
} from './types.js';

/** Writes the character's module sheet to its campaign YAML file. */
export function exportCharacter(
  options: Pick<CharacterServiceOptions, 'dataDir' | 'repo'>,
  input: { campaignId: string; characterId: string }
) {
  const character = options.repo.get(input.characterId);

  if (!character || character.campaignId !== input.campaignId) {
    throw new Error(`Character not found: ${input.characterId}`);
  }

  const filePath = buildCampaignCharacterPath(options.dataDir, input.campaignId, input.characterId);

  writeYamlFile(filePath, character.moduleSheet);
  return { filePath };
}

/**
 * Reads the campaign YAML file back as the next sheet version, then reconciles the owned
 * runtime collections and the runtime state in one transaction.
 */
export function reloadCharacter(
  options: CharacterServiceOptions,
  validator: CharacterSchemaValidator,
  input: { campaignId: string; characterId: string }
): ReloadCharacterResult {
  const character = options.repo.get(input.characterId);

  if (!character || character.campaignId !== input.campaignId) {
    throw new Error(`Character not found: ${input.characterId}`);
  }

  const filePath = buildCampaignCharacterPath(options.dataDir, input.campaignId, input.characterId);
  const moduleSheet = validator.validate(readYamlFile(filePath));
  const summary = summarizeModuleSheet(
    {
      ...character,
      moduleSheet
    },
    options.system.character.mappings
  );
  const compiled = compileDerivedStateIfEnabled({
    characterId: character.id,
    sheetVersion: character.sheetVersion + 1,
    moduleSheet,
    options
  });

  const nextRecord = {
    ...character,
    sheetVersion: character.sheetVersion + 1,
    moduleSheet,
    derivedCache: mergeCharacterSummaryIntoDerivedCache({
      derivedCache: compiled?.derivedCacheView ?? {},
      summary
    })
  };

  const reconciliation = options.transaction(() => {
    options.repo.upsert(nextRecord);

    if (compiled && options.advancementDerivedStateService) {
      options.advancementDerivedStateService.upsert({
        characterId: nextRecord.id,
        compiled
      });
    }

    const owner = { kind: 'character' as const, id: nextRecord.id };
    const collectionReconciliation = options.ownedRuntimeCollections?.reconcileCharacterCollections(
      {
        owner,
        grantedPowerRefs: options.ownedRuntimeCollections.listGrantedPowerRefs(owner),
        isItemAssignmentLegal: (item) =>
          options.ownedRuntimeCollectionsLookup?.isItemAssignmentLegal?.({
            character: nextRecord,
            item
          }) ?? true,
        isPreparationLegal: (powerRef) =>
          options.ownedRuntimeCollectionsLookup?.isPreparationLegal?.({
            character: nextRecord,
            powerRef
          }) ?? true
      }
    );
    const reconciliation = options.projectionService.reconcileCharacterState({
      character: nextRecord,
      trigger: 'reloaded'
    });

    return collectionReconciliation
      ? { reconciliation, collectionReconciliation }
      : { reconciliation };
  });

  return reconciliation;
}
