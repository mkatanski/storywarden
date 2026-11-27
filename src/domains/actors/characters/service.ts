import type { CharacterCreationDraft } from './creation-types.js';
import type { CharacterStateReconciliation } from '../state/projection-service.js';
import { createCharacterSchemaValidator } from './schema-validator.js';
import { summarizeModuleSheet } from './summary.js';
import type { CharacterSummary } from './types.js';
import { CampaignSheetFiles } from './service/campaign-sheet-file.js';
import { DerivedStateCompiler } from './service/derived-state.js';
import { NewCharacters } from './service/new-character.js';
import { RuntimeCollectionSeeder } from './service/runtime-collection-seeds.js';
import type {
  CharacterServiceDeps,
  NewCharacterResult,
  ReloadCharacterResult,
  RuntimeCharacterRecord
} from './service/types.js';

export type { CharacterServiceDeps } from './service/types.js';

/**
 * A campaign's player characters: creates and imports them, exports and reloads their sheets as
 * YAML, refreshes their derived state, and lists their summaries. Every write reconciles the
 * character's runtime state in the same transaction.
 */
export class CharacterService {
  private readonly derivedState: DerivedStateCompiler;
  private readonly newCharacters: NewCharacters;
  private readonly sheetFiles: CampaignSheetFiles;

  constructor(private readonly deps: CharacterServiceDeps) {
    this.derivedState = new DerivedStateCompiler(deps);
    this.newCharacters = new NewCharacters({
      ...deps,
      derivedState: this.derivedState,
      seeder: new RuntimeCollectionSeeder(deps.ownedRuntimeCollections, deps.system)
    });
    this.sheetFiles = new CampaignSheetFiles({ ...deps, derivedState: this.derivedState });
  }

  persistCompletedDraft(input: {
    campaignId: string;
    draft: CharacterCreationDraft;
  }): NewCharacterResult {
    return this.newCharacters.persistCompletedDraft(input);
  }

  importLibraryCharacter(input: { campaignId: string; templateId: string }): NewCharacterResult {
    return this.newCharacters.importLibraryCharacter(input);
  }

  exportCharacter(input: { campaignId: string; characterId: string }): { filePath: string } {
    return this.sheetFiles.exportCharacter(input);
  }

  reloadCharacter(input: { campaignId: string; characterId: string }): ReloadCharacterResult {
    return this.sheetFiles.reloadCharacter(input);
  }

  /**
   * Recompiles the derived cache (unless a runtime collection changed and the system seeds
   * none) and reconciles the character's runtime state without a new sheet version.
   */
  refreshCharacterProjection(input: {
    campaignId: string;
    characterId: string;
    trigger: 'runtime_collection_mutated' | 'startup';
  }): CharacterStateReconciliation {
    const character = this.deps.repo.get(input.characterId);

    if (!character || character.campaignId !== input.campaignId) {
      throw new Error(`Character not found: ${input.characterId}`);
    }

    const shouldRefreshDerivedCache =
      input.trigger !== 'runtime_collection_mutated' ||
      !!this.deps.system.character.runtimeCollections;
    const compiled = shouldRefreshDerivedCache
      ? this.derivedState.compileIfEnabled({
          characterId: character.id,
          sheetVersion: character.sheetVersion,
          moduleSheet: character.moduleSheet,
          runtimeCollections: this.derivedState.buildRuntimeCollectionsView(character.id)
        })
      : null;
    const nextRecord: RuntimeCharacterRecord = compiled
      ? {
          ...character,
          derivedCache: this.derivedState.mergeCompiledDerivedCache(character, compiled)
        }
      : character;

    return this.deps.transaction(() => {
      if (compiled && this.deps.advancementDerivedStateService) {
        this.deps.repo.upsert(nextRecord);
        this.deps.advancementDerivedStateService.upsert({
          characterId: nextRecord.id,
          compiled
        });
      }

      return this.deps.projectionService.reconcileCharacterState({
        character: {
          ...nextRecord,
          derivedCache: nextRecord.derivedCache ?? {}
        },
        trigger: input.trigger
      });
    });
  }

  /** Stored summaries, overridden by summaries freshly computed from each module sheet. */
  listSummaries(campaignId: string): CharacterSummary[] {
    const summaries = new Map(
      this.deps.repo.listSummaries(campaignId).map((summary) => [summary.id, summary] as const)
    );

    for (const { id } of this.deps.repo.listByCampaign(campaignId)) {
      const character = this.deps.repo.get(id);

      if (character) {
        summaries.set(id, summarizeModuleSheet(character, this.deps.system.character.mappings));
      }
    }

    return Array.from(summaries.values());
  }
}

/**
 * Migration wrapper for SW-65: composition and tests still call it. It reads the character schema,
 * which the constructor may not. Removed with the other `createX` wrappers.
 */
export function createCharacterService(
  options: Omit<CharacterServiceDeps, 'validator'>
): CharacterService {
  return new CharacterService({
    ...options,
    validator: createCharacterSchemaValidator(options.system.character.schemaPath)
  });
}
