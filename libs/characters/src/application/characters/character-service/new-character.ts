import { randomUUID } from 'node:crypto';
import type { CharacterCreationDraft } from '../../../domain/character-creation.types';
import {
  mergeCharacterSummaryIntoDerivedCache,
  summarizeModuleSheet
} from '../../../domain/character-summary';
import type { CharactersSystem } from '../../ports/characters-system-source.port';
import type { CharactersCampaignContext } from '../../characters-context.types';
import type { DerivedStateCompiler } from './derived-state';
import type { RuntimeCollectionSeeder } from './runtime-collection-seeds';
import type { CharacterServiceDeps, NewCharacterResult } from './types';

export type NewCharactersDeps = Pick<
  CharacterServiceDeps,
  | 'repo'
  | 'transaction'
  | 'projectionService'
  | 'advancementDerivedStateService'
  | 'systems'
  | 'schemas'
  | 'files'
> & {
  derivedState: DerivedStateCompiler;
  seeder: RuntimeCollectionSeeder;
};

/** Writes new player characters: completed creation drafts, and copies of character templates. */
export class NewCharacters {
  constructor(private readonly deps: NewCharactersDeps) {}

  persistCompletedDraft(
    campaign: CharactersCampaignContext,
    input: { draft: CharacterCreationDraft }
  ): NewCharacterResult {
    const id = randomUUID();
    const moduleSheet = this.deps.schemas.validatorFor(campaign.system).validate(input.draft.sheet);

    return this.persistNewCharacter(campaign, {
      id,
      moduleSheet,
      trigger: 'created'
    });
  }

  /** Copies a template from the system's bundled templates or the data library. */
  importLibraryCharacter(
    campaign: CharactersCampaignContext,
    input: { templateId: string }
  ): NewCharacterResult {
    const system = this.deps.systems.get(campaign.system);
    const validator = this.deps.schemas.validatorFor(campaign.system);
    const moduleSheet = validator.validate(
      this.deps.files.readTemplate({
        charactersRoot: system.templates?.charactersRoot,
        systemModuleId: system.id,
        templateId: input.templateId
      })
    );
    const id = randomUUID();

    return this.persistNewCharacter(campaign, {
      id,
      moduleSheet,
      sourceLibraryId: input.templateId,
      trigger: 'imported'
    });
  }

  /**
   * Writes a new player character at sheet version 1, seeds its runtime collections from
   * the sheet and reconciles its runtime state, all in one transaction.
   */
  private persistNewCharacter(
    campaign: CharactersCampaignContext,
    input: {
      id: string;
      moduleSheet: Record<string, unknown>;
      sourceLibraryId?: string;
      trigger: 'created' | 'imported';
    }
  ): NewCharacterResult {
    const { id, moduleSheet } = input;
    const system: CharactersSystem = this.deps.systems.get(campaign.system);
    const libraryOrigin =
      input.sourceLibraryId === undefined ? {} : { sourceLibraryId: input.sourceLibraryId };
    const summary = summarizeModuleSheet(
      {
        id,
        kind: 'player',
        ...libraryOrigin,
        moduleSheet
      },
      system.character.mappings
    );
    const compiled = this.deps.derivedState.compileIfEnabled(campaign, {
      characterId: id,
      sheetVersion: 1,
      moduleSheet
    });

    let record = {
      id,
      campaignId: campaign.campaignId,
      systemModuleId: system.id,
      systemModuleVersion: system.version,
      kind: 'player',
      sheetVersion: 1,
      ...libraryOrigin,
      moduleSheet,
      derivedCache: mergeCharacterSummaryIntoDerivedCache({
        derivedCache: compiled?.derivedCacheView ?? {},
        summary
      })
    };

    const reconciliation = this.deps.transaction.run(() => {
      this.deps.repo.upsert(record);

      if (compiled) {
        this.deps.advancementDerivedStateService.upsert({
          characterId: record.id,
          compiled
        });
      }

      if (this.deps.seeder.seedFromSheet(campaign, system, record)) {
        const seededCompiled = this.deps.derivedState.compileIfEnabled(campaign, {
          characterId: record.id,
          sheetVersion: record.sheetVersion,
          moduleSheet: record.moduleSheet,
          runtimeCollections: this.deps.derivedState.buildRuntimeCollectionsView(
            campaign,
            record.id
          )
        });

        if (seededCompiled) {
          record = {
            ...record,
            derivedCache: this.deps.derivedState.mergeCompiledDerivedCache(
              system,
              record,
              seededCompiled
            )
          };
          this.deps.repo.upsert(record);
          this.deps.advancementDerivedStateService.upsert({
            characterId: record.id,
            compiled: seededCompiled
          });
        }
      }

      return this.deps.projectionService.reconcileCharacterState(campaign, {
        character: record,
        trigger: input.trigger
      });
    });

    return { characterId: id, reconciliation };
  }
}
