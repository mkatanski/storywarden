import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import type { CharacterCreationDraft } from '../../../domain/character-creation.types';
import {
  buildBundledTemplateCharacterPath,
  buildLibraryCharacterPath,
  readYamlFile
} from '../../../infrastructure/character-files';
import {
  mergeCharacterSummaryIntoDerivedCache,
  summarizeModuleSheet
} from '../../../domain/character-summary';
import type { DerivedStateCompiler } from './derived-state';
import type { RuntimeCollectionSeeder } from './runtime-collection-seeds';
import type { CharacterServiceDeps, NewCharacterResult } from './types';

export type NewCharactersDeps = Pick<
  CharacterServiceDeps,
  | 'dataDir'
  | 'repo'
  | 'transaction'
  | 'projectionService'
  | 'advancementDerivedStateService'
  | 'system'
  | 'validator'
> & {
  derivedState: DerivedStateCompiler;
  seeder: RuntimeCollectionSeeder;
};

function requireReadableFile(filePath: string) {
  try {
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

/** Writes new player characters: completed creation drafts, and copies of character templates. */
export class NewCharacters {
  constructor(private readonly deps: NewCharactersDeps) {}

  persistCompletedDraft(input: {
    campaignId: string;
    draft: CharacterCreationDraft;
  }): NewCharacterResult {
    const id = randomUUID();
    const moduleSheet = this.deps.validator.validate(input.draft.sheet);

    return this.persistNewCharacter({
      id,
      campaignId: input.campaignId,
      moduleSheet,
      trigger: 'created'
    });
  }

  /** Copies a template from the system's bundled templates or the data library. */
  importLibraryCharacter(input: { campaignId: string; templateId: string }): NewCharacterResult {
    const filePath = this.resolveTemplatePath(input.templateId);
    const moduleSheet = this.deps.validator.validate(readYamlFile(filePath));
    const id = randomUUID();

    return this.persistNewCharacter({
      id,
      campaignId: input.campaignId,
      moduleSheet,
      sourceLibraryId: input.templateId,
      trigger: 'imported'
    });
  }

  private resolveTemplatePath(templateId: string) {
    const bundledTemplatePath = this.deps.system.templates?.charactersRoot
      ? buildBundledTemplateCharacterPath(this.deps.system.templates.charactersRoot, templateId)
      : null;

    if (bundledTemplatePath && requireReadableFile(bundledTemplatePath)) {
      return bundledTemplatePath;
    }

    const libraryTemplatePath = buildLibraryCharacterPath(
      this.deps.dataDir,
      this.deps.system.id,
      templateId
    );

    if (requireReadableFile(libraryTemplatePath)) {
      return libraryTemplatePath;
    }

    throw new Error(
      `Character template not found: ${templateId} (checked system templates and data library)`
    );
  }

  /**
   * Writes a new player character at sheet version 1, seeds its runtime collections from
   * the sheet and reconciles its runtime state, all in one transaction.
   */
  private persistNewCharacter(input: {
    id: string;
    campaignId: string;
    moduleSheet: Record<string, unknown>;
    sourceLibraryId?: string;
    trigger: 'created' | 'imported';
  }): NewCharacterResult {
    const { id, moduleSheet } = input;
    const libraryOrigin =
      input.sourceLibraryId === undefined ? {} : { sourceLibraryId: input.sourceLibraryId };
    const summary = summarizeModuleSheet(
      {
        id,
        kind: 'player',
        ...libraryOrigin,
        moduleSheet
      },
      this.deps.system.character.mappings
    );
    const compiled = this.deps.derivedState.compileIfEnabled({
      characterId: id,
      sheetVersion: 1,
      moduleSheet
    });

    let record = {
      id,
      campaignId: input.campaignId,
      systemModuleId: this.deps.system.id,
      systemModuleVersion: this.deps.system.version,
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

      if (compiled && this.deps.advancementDerivedStateService) {
        this.deps.advancementDerivedStateService.upsert({
          characterId: record.id,
          compiled
        });
      }

      if (this.deps.seeder.seedFromSheet(record)) {
        const seededCompiled = this.deps.derivedState.compileIfEnabled({
          characterId: record.id,
          sheetVersion: record.sheetVersion,
          moduleSheet: record.moduleSheet,
          runtimeCollections: this.deps.derivedState.buildRuntimeCollectionsView(record.id)
        });

        if (seededCompiled && this.deps.advancementDerivedStateService) {
          record = {
            ...record,
            derivedCache: this.deps.derivedState.mergeCompiledDerivedCache(record, seededCompiled)
          };
          this.deps.repo.upsert(record);
          this.deps.advancementDerivedStateService.upsert({
            characterId: record.id,
            compiled: seededCompiled
          });
        }
      }

      return this.deps.projectionService.reconcileCharacterState({
        character: record,
        trigger: input.trigger
      });
    });

    return { characterId: id, reconciliation };
  }
}
