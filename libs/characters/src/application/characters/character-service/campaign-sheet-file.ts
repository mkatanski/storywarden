import {
  buildCampaignCharacterPath,
  readYamlFile,
  writeYamlFile
} from '../../../infrastructure/character-files';
import {
  mergeCharacterSummaryIntoDerivedCache,
  summarizeModuleSheet
} from '../../../domain/character-summary';
import type { DerivedStateCompiler } from './derived-state';
import type { CharacterServiceDeps, ReloadCharacterResult } from './types';

export type CampaignSheetFilesDeps = Pick<
  CharacterServiceDeps,
  | 'dataDir'
  | 'repo'
  | 'transaction'
  | 'projectionService'
  | 'advancementDerivedStateService'
  | 'ownedRuntimeCollections'
  | 'ownedRuntimeCollectionsLookup'
  | 'system'
  | 'validator'
> & {
  derivedState: DerivedStateCompiler;
};

/** Each character's module sheet as a YAML file in its campaign folder, for editing by hand. */
export class CampaignSheetFiles {
  constructor(private readonly deps: CampaignSheetFilesDeps) {}

  /** Writes the character's module sheet to its campaign YAML file. */
  exportCharacter(input: { campaignId: string; characterId: string }): { filePath: string } {
    const character = this.deps.repo.get(input.characterId);

    if (!character || character.campaignId !== input.campaignId) {
      throw new Error(`Character not found: ${input.characterId}`);
    }

    const filePath = buildCampaignCharacterPath(
      this.deps.dataDir,
      input.campaignId,
      input.characterId
    );

    writeYamlFile(filePath, character.moduleSheet);
    return { filePath };
  }

  /**
   * Reads the campaign YAML file back as the next sheet version, then reconciles the owned
   * runtime collections and the runtime state in one transaction.
   */
  reloadCharacter(input: { campaignId: string; characterId: string }): ReloadCharacterResult {
    const character = this.deps.repo.get(input.characterId);

    if (!character || character.campaignId !== input.campaignId) {
      throw new Error(`Character not found: ${input.characterId}`);
    }

    const filePath = buildCampaignCharacterPath(
      this.deps.dataDir,
      input.campaignId,
      input.characterId
    );
    const moduleSheet = this.deps.validator.validate(readYamlFile(filePath));
    const summary = summarizeModuleSheet(
      {
        ...character,
        moduleSheet
      },
      this.deps.system.character.mappings
    );
    const compiled = this.deps.derivedState.compileIfEnabled({
      characterId: character.id,
      sheetVersion: character.sheetVersion + 1,
      moduleSheet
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

    const reconciliation = this.deps.transaction.run(() => {
      this.deps.repo.upsert(nextRecord);

      if (compiled && this.deps.advancementDerivedStateService) {
        this.deps.advancementDerivedStateService.upsert({
          characterId: nextRecord.id,
          compiled
        });
      }

      const owner = { kind: 'character' as const, id: nextRecord.id };
      const collectionReconciliation =
        this.deps.ownedRuntimeCollections?.reconcileCharacterCollections({
          owner,
          grantedPowerRefs: this.deps.ownedRuntimeCollections.listGrantedPowerRefs(owner),
          isItemAssignmentLegal: (item) =>
            this.deps.ownedRuntimeCollectionsLookup?.isItemAssignmentLegal?.({
              character: nextRecord,
              item
            }) ?? true,
          isPreparationLegal: (powerRef) =>
            this.deps.ownedRuntimeCollectionsLookup?.isPreparationLegal?.({
              character: nextRecord,
              powerRef
            }) ?? true
        });
      const reconciliation = this.deps.projectionService.reconcileCharacterState({
        character: nextRecord,
        trigger: 'reloaded'
      });

      return collectionReconciliation
        ? { reconciliation, collectionReconciliation }
        : { reconciliation };
    });

    return reconciliation;
  }
}
