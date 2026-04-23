import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import type { CharacterCreationDraft } from './creation-types.js';
import type { CharacterSummary } from '../core/types.js';
import {
  buildBundledTemplateCharacterPath,
  buildCampaignCharacterPath,
  buildLibraryCharacterPath,
  readYamlFile,
  writeYamlFile
} from './files.js';
import { createCharacterSchemaValidator } from './schema-validator.js';
import type {
  CharacterStateProjectionService,
  CharacterStateReconciliation
} from '../character-state/projection-service.js';
import type { CompiledCharacterDerivedState } from '../advancement-derived-state/types.js';
import type { PackScopedRef } from '../capabilities/types.js';
import {
  mergeCharacterSummaryIntoDerivedCache,
  summarizeModuleSheet
} from './summary.js';
import type { OwnedItemInstance } from '../owned-runtime-collections/types.js';
import type { OwnedRuntimeCollectionsService } from '../owned-runtime-collections/service.js';

type RuntimeCharacterRecord = {
  id: string;
  campaignId: string;
  systemModuleId: string;
  systemModuleVersion: string;
  kind: string;
  sheetVersion: number;
  sourceLibraryId?: string;
  moduleSheet: Record<string, unknown>;
  derivedCache?: Record<string, unknown>;
};

type CharacterRepositoryLike = {
  get(id: string): RuntimeCharacterRecord | null;
  upsert(input: RuntimeCharacterRecord): void;
  listByCampaign(campaignId: string): Array<{ id: string }>;
  listSummaries(campaignId: string): CharacterSummary[];
};

type CharacterServiceOptions = {
  dataDir: string;
  repo: CharacterRepositoryLike;
  transaction: <T>(work: () => T) => T;
  projectionService: CharacterStateProjectionService;
  advancementDerivedStateService?: {
    compile(input: {
      characterId: string;
      sheetVersion: number;
      moduleSheet: Record<string, unknown>;
      lookup: Record<string, unknown>;
    }): CompiledCharacterDerivedState | null;
    upsert(input: {
      characterId: string;
      compiled: CompiledCharacterDerivedState;
    }): void;
  };
  advancementDerivedStateLookup?: Record<string, unknown>;
  ownedRuntimeCollections?: Pick<
    OwnedRuntimeCollectionsService,
    'listGrantedPowerRefs' | 'reconcileCharacterCollections'
  >;
  ownedRuntimeCollectionsLookup?: {
    isItemAssignmentLegal?: (input: {
      character: RuntimeCharacterRecord;
      item: OwnedItemInstance;
    }) => boolean;
    isPreparationLegal?: (input: {
      character: RuntimeCharacterRecord;
      powerRef: PackScopedRef;
    }) => boolean;
  };
  system: {
    id: string;
    version: string;
    character: {
      schemaPath: string;
      mappings: {
        displayName: string;
        summary: string[];
      };
    };
    templates?: {
      charactersRoot: string;
    };
  };
};

function compileDerivedStateIfEnabled(input: {
  characterId: string;
  sheetVersion: number;
  moduleSheet: Record<string, unknown>;
  options: CharacterServiceOptions;
}) {
  if (!input.options.advancementDerivedStateService) {
    return null;
  }

  if (!input.options.advancementDerivedStateLookup) {
    throw new Error(
      'advancementDerivedStateLookup is required when advancementDerivedStateService is configured'
    );
  }

  return input.options.advancementDerivedStateService.compile({
    characterId: input.characterId,
    sheetVersion: input.sheetVersion,
    moduleSheet: input.moduleSheet,
    lookup: input.options.advancementDerivedStateLookup
  });
}

function resolveTemplatePath(
  options: Pick<CharacterServiceOptions, 'dataDir' | 'system'>,
  templateId: string
) {
  const bundledTemplatePath = options.system.templates?.charactersRoot
    ? buildBundledTemplateCharacterPath(options.system.templates.charactersRoot, templateId)
    : null;

  if (bundledTemplatePath && requireReadableFile(bundledTemplatePath)) {
    return bundledTemplatePath;
  }

  const libraryTemplatePath = buildLibraryCharacterPath(
    options.dataDir,
    options.system.id,
    templateId
  );

  if (requireReadableFile(libraryTemplatePath)) {
    return libraryTemplatePath;
  }

  throw new Error(
    `Character template not found: ${templateId} (checked system templates and data library)`
  );
}

function requireReadableFile(filePath: string) {
  try {
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

export function createCharacterService(options: CharacterServiceOptions) {
  const validator = createCharacterSchemaValidator(options.system.character.schemaPath);

  return {
    persistCompletedDraft(input: {
      campaignId: string;
      draft: CharacterCreationDraft;
    }): { characterId: string; reconciliation: CharacterStateReconciliation } {
      const id = randomUUID();
      const moduleSheet = validator.validate(input.draft.sheet);
      const summary = summarizeModuleSheet(
        {
          id,
          kind: 'player',
          moduleSheet
        },
        options.system.character.mappings
      );
      const compiled = compileDerivedStateIfEnabled({
        characterId: id,
        sheetVersion: 1,
        moduleSheet,
        options
      });

      const record = {
        id,
        campaignId: input.campaignId,
        systemModuleId: options.system.id,
        systemModuleVersion: options.system.version,
        kind: 'player',
        sheetVersion: 1,
        moduleSheet,
        derivedCache: mergeCharacterSummaryIntoDerivedCache({
          derivedCache: compiled?.derivedCacheView ?? {},
          summary
        })
      };

      const reconciliation = options.transaction(() => {
        options.repo.upsert(record);

        if (compiled && options.advancementDerivedStateService) {
          options.advancementDerivedStateService.upsert({
            characterId: record.id,
            compiled
          });
        }

        return options.projectionService.reconcileCharacterState({
          character: record,
          trigger: 'created'
        });
      });

      return { characterId: id, reconciliation };
    },
    importLibraryCharacter(input: {
      campaignId: string;
      templateId: string;
    }): { characterId: string; reconciliation: CharacterStateReconciliation } {
      const filePath = resolveTemplatePath(options, input.templateId);
      const moduleSheet = validator.validate(readYamlFile(filePath));
      const id = randomUUID();
      const summary = summarizeModuleSheet(
        {
          id,
          kind: 'player',
          sourceLibraryId: input.templateId,
          moduleSheet
        },
        options.system.character.mappings
      );
      const compiled = compileDerivedStateIfEnabled({
        characterId: id,
        sheetVersion: 1,
        moduleSheet,
        options
      });

      const record = {
        id,
        campaignId: input.campaignId,
        systemModuleId: options.system.id,
        systemModuleVersion: options.system.version,
        kind: 'player',
        sheetVersion: 1,
        sourceLibraryId: input.templateId,
        moduleSheet,
        derivedCache: mergeCharacterSummaryIntoDerivedCache({
          derivedCache: compiled?.derivedCacheView ?? {},
          summary
        })
      };

      const reconciliation = options.transaction(() => {
        options.repo.upsert(record);

        if (compiled && options.advancementDerivedStateService) {
          options.advancementDerivedStateService.upsert({
            characterId: record.id,
            compiled
          });
        }

        return options.projectionService.reconcileCharacterState({
          character: record,
          trigger: 'imported'
        });
      });

      return { characterId: id, reconciliation };
    },
    exportCharacter(input: { campaignId: string; characterId: string }) {
      const character = options.repo.get(input.characterId);

      if (!character || character.campaignId !== input.campaignId) {
        throw new Error(`Character not found: ${input.characterId}`);
      }

      const filePath = buildCampaignCharacterPath(
        options.dataDir,
        input.campaignId,
        input.characterId
      );

      writeYamlFile(filePath, character.moduleSheet);
      return { filePath };
    },
    reloadCharacter(input: { campaignId: string; characterId: string }): {
      reconciliation: CharacterStateReconciliation;
      collectionReconciliation?: ReturnType<
        NonNullable<CharacterServiceOptions['ownedRuntimeCollections']>['reconcileCharacterCollections']
      >;
    } {
      const character = options.repo.get(input.characterId);

      if (!character || character.campaignId !== input.campaignId) {
        throw new Error(`Character not found: ${input.characterId}`);
      }

      const filePath = buildCampaignCharacterPath(
        options.dataDir,
        input.campaignId,
        input.characterId
      );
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
    },
    listSummaries(campaignId: string) {
      const summaries = new Map(
        options.repo.listSummaries(campaignId).map((summary) => [summary.id, summary] as const)
      );

      for (const { id } of options.repo.listByCampaign(campaignId)) {
        const character = options.repo.get(id);

        if (character) {
          summaries.set(id, summarizeModuleSheet(character, options.system.character.mappings));
        }
      }

      return Array.from(summaries.values());
    }
  };
}
