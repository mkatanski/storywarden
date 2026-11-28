import type { CampaignContext } from '@storywarden/shared/domain';
import {
  mergeCharacterSummaryIntoDerivedCache,
  summarizeModuleSheet
} from '../../../domain/character-summary';
import type { CharactersCampaignContext } from '../../characters-context.types';
import type { DerivedStateCompiler } from './derived-state';
import type { CharacterServiceDeps, ReloadCharacterResult } from './types';

export type CampaignSheetFilesDeps = Pick<
  CharacterServiceDeps,
  | 'repo'
  | 'transaction'
  | 'projectionService'
  | 'advancementDerivedStateService'
  | 'ownedRuntimeCollections'
  | 'systems'
  | 'schemas'
  | 'files'
> & {
  derivedState: DerivedStateCompiler;
};

/** Each character's module sheet as a YAML file in its campaign folder, for editing by hand. */
export class CampaignSheetFiles {
  constructor(private readonly deps: CampaignSheetFilesDeps) {}

  /** Writes the character's module sheet to its campaign YAML file. */
  exportCharacter(campaign: CampaignContext, input: { characterId: string }): { filePath: string } {
    const character = this.deps.repo.get(input.characterId);

    if (!character || character.campaignId !== campaign.campaignId) {
      throw new Error(`Character not found: ${input.characterId}`);
    }

    return {
      filePath: this.deps.files.writeCampaignSheet(
        campaign.campaignId,
        input.characterId,
        character.moduleSheet
      )
    };
  }

  /**
   * Reads the campaign YAML file back as the next sheet version, then reconciles the owned
   * runtime collections and the runtime state in one transaction.
   */
  reloadCharacter(
    campaign: CharactersCampaignContext,
    input: { characterId: string }
  ): ReloadCharacterResult {
    const character = this.deps.repo.get(input.characterId);

    if (!character || character.campaignId !== campaign.campaignId) {
      throw new Error(`Character not found: ${input.characterId}`);
    }

    const system = this.deps.systems.get(campaign.system);
    const validator = this.deps.schemas.validatorFor(campaign.system);
    const moduleSheet = validator.validate(
      this.deps.files.readCampaignSheet(campaign.campaignId, input.characterId)
    );
    const summary = summarizeModuleSheet(
      {
        ...character,
        moduleSheet
      },
      system.character.mappings
    );
    const compiled = this.deps.derivedState.compileIfEnabled(campaign, {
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

    return this.deps.transaction.run(() => {
      this.deps.repo.upsert(nextRecord);

      if (compiled) {
        this.deps.advancementDerivedStateService.upsert({
          characterId: nextRecord.id,
          compiled
        });
      }

      const owner = { kind: 'character' as const, id: nextRecord.id };
      const lookup = campaign.ownedRuntimeCollectionsLookup;
      const collectionReconciliation =
        this.deps.ownedRuntimeCollections.reconcileCharacterCollections({
          owner,
          grantedPowerRefs: this.deps.ownedRuntimeCollections.listGrantedPowerRefs(campaign, owner),
          isItemAssignmentLegal: (item) =>
            lookup?.isItemAssignmentLegal?.({ character: nextRecord, item }) ?? true,
          isPreparationLegal: (powerRef) =>
            lookup?.isPreparationLegal?.({ character: nextRecord, powerRef }) ?? true
        });
      const reconciliation = this.deps.projectionService.reconcileCharacterState(campaign, {
        character: nextRecord,
        trigger: 'reloaded'
      });

      return { reconciliation, collectionReconciliation };
    });
  }
}
