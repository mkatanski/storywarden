import { Injectable } from '@nestjs/common';
import { TransactionRunner } from '@storywarden/core/database';
import type { CampaignContext } from '@storywarden/shared/domain';
import type { CharacterCreationDraft } from '../../domain/character-creation.types';
import { summarizeModuleSheet } from '../../domain/character-summary';
import type { CharacterSummary, RuntimeCharacterRecord } from '../../domain/character.types';
import { CharacterRepository } from '../ports/character.repository';
import { CharacterRulesLookups } from '../ports/character-rules-lookups.port';
import { CharacterSchemas } from '../ports/character-schemas.port';
import { CharacterSheetFiles } from '../ports/character-sheet-files.port';
import { CharactersSystemSource } from '../ports/characters-system-source.port';
import { AdvancementDerivedStateService } from '../advancement/advancement-derived-state.service';
import { OwnedRuntimeCollectionsService } from '../owned-collections/owned-runtime-collections.service';
import {
  CharacterStateProjectionService,
  type CharacterStateReconciliation
} from '../state/character-state-projection.service';
import { CampaignSheetFiles } from './character-service/campaign-sheet-file';
import { DerivedStateCompiler } from './character-service/derived-state';
import { NewCharacters } from './character-service/new-character';
import { RuntimeCollectionSeeder } from './character-service/runtime-collection-seeds';
import type {
  CharacterServiceDeps,
  NewCharacterResult,
  ReloadCharacterResult
} from './character-service/types';

/**
 * A campaign's player characters: creates and imports them, exports and reloads their sheets as
 * YAML, refreshes their derived state, and lists their summaries. Every write reconciles the
 * character's runtime state in the same transaction.
 */
@Injectable()
export class CharacterService {
  private readonly deps: CharacterServiceDeps;
  private readonly derivedState: DerivedStateCompiler;
  private readonly newCharacters: NewCharacters;
  private readonly sheetFiles: CampaignSheetFiles;

  // Nest injects each collaborator by type, so they come one by one; the internals share them as
  // one `CharacterServiceDeps`.
  constructor(
    repo: CharacterRepository,
    transaction: TransactionRunner,
    projectionService: CharacterStateProjectionService,
    advancementDerivedStateService: AdvancementDerivedStateService,
    ownedRuntimeCollections: OwnedRuntimeCollectionsService,
    systems: CharactersSystemSource,
    rulesLookups: CharacterRulesLookups,
    schemas: CharacterSchemas,
    files: CharacterSheetFiles
  ) {
    this.deps = {
      repo,
      transaction,
      projectionService,
      advancementDerivedStateService,
      ownedRuntimeCollections,
      systems,
      rulesLookups,
      schemas,
      files
    };
    this.derivedState = new DerivedStateCompiler(this.deps);
    this.newCharacters = new NewCharacters({
      ...this.deps,
      derivedState: this.derivedState,
      seeder: new RuntimeCollectionSeeder(ownedRuntimeCollections)
    });
    this.sheetFiles = new CampaignSheetFiles({ ...this.deps, derivedState: this.derivedState });
  }

  persistCompletedDraft(
    campaign: CampaignContext,
    input: { draft: CharacterCreationDraft }
  ): NewCharacterResult {
    return this.newCharacters.persistCompletedDraft(campaign, input);
  }

  importLibraryCharacter(
    campaign: CampaignContext,
    input: { templateId: string }
  ): NewCharacterResult {
    return this.newCharacters.importLibraryCharacter(campaign, input);
  }

  exportCharacter(campaign: CampaignContext, input: { characterId: string }): { filePath: string } {
    return this.sheetFiles.exportCharacter(campaign, input);
  }

  reloadCharacter(
    campaign: CampaignContext,
    input: { characterId: string }
  ): ReloadCharacterResult {
    return this.sheetFiles.reloadCharacter(campaign, input);
  }

  /**
   * Recompiles the derived cache (unless a runtime collection changed and the system seeds
   * none) and reconciles the character's runtime state without a new sheet version.
   */
  refreshCharacterProjection(
    campaign: CampaignContext,
    input: {
      characterId: string;
      trigger: 'runtime_collection_mutated' | 'startup';
    }
  ): CharacterStateReconciliation {
    const character = this.deps.repo.get(input.characterId);

    if (!character || character.campaignId !== campaign.campaignId) {
      throw new Error(`Character not found: ${input.characterId}`);
    }

    const system = this.deps.systems.get(campaign.system);
    const shouldRefreshDerivedCache =
      input.trigger !== 'runtime_collection_mutated' || !!system.character.runtimeCollections;
    const compiled = shouldRefreshDerivedCache
      ? this.derivedState.compileIfEnabled(campaign, {
          characterId: character.id,
          sheetVersion: character.sheetVersion,
          moduleSheet: character.moduleSheet,
          runtimeCollections: this.derivedState.buildRuntimeCollectionsView(campaign, character.id)
        })
      : null;
    const nextRecord: RuntimeCharacterRecord = compiled
      ? {
          ...character,
          derivedCache: this.derivedState.mergeCompiledDerivedCache(system, character, compiled)
        }
      : character;

    return this.deps.transaction.run(() => {
      if (compiled) {
        this.deps.repo.upsert(nextRecord);
        this.deps.advancementDerivedStateService.upsert({
          characterId: nextRecord.id,
          compiled
        });
      }

      return this.deps.projectionService.reconcileCharacterState(campaign, {
        character: {
          ...nextRecord,
          derivedCache: nextRecord.derivedCache ?? {}
        },
        trigger: input.trigger
      });
    });
  }

  /** Stored summaries, overridden by summaries freshly computed from each module sheet. */
  listSummaries(campaign: CampaignContext): CharacterSummary[] {
    const { mappings } = this.deps.systems.get(campaign.system).character;
    const summaries = new Map(
      this.deps.repo
        .listSummaries(campaign.campaignId)
        .map((summary) => [summary.id, summary] as const)
    );

    for (const { id } of this.deps.repo.listByCampaign(campaign.campaignId)) {
      const character = this.deps.repo.get(id);

      if (character) {
        summaries.set(id, summarizeModuleSheet(character, mappings));
      }
    }

    return Array.from(summaries.values());
  }
}
