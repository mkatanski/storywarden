import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import type { CharacterCreationDraft } from './creation-types.js';
import type { CharacterSummary } from '../core/types.js';
import { getPointer } from './json-pointer.js';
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
import type {
  CompiledCharacterDerivedState,
  DerivedRuntimeCollectionsView
} from '../advancement-derived-state/types.js';
import type { PackScopedRef } from '../capabilities/types.js';
import { mergeCharacterSummaryIntoDerivedCache, summarizeModuleSheet } from './summary.js';
import type { OwnedItemInstance, OwnedItemLocation } from '../owned-runtime-collections/types.js';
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
      runtimeCollections?: DerivedRuntimeCollectionsView;
      lookup: Record<string, unknown>;
    }): CompiledCharacterDerivedState | null;
    upsert(input: { characterId: string; compiled: CompiledCharacterDerivedState }): void;
  };
  advancementDerivedStateLookup?: Record<string, unknown>;
  ownedRuntimeCollections?: Pick<
    OwnedRuntimeCollectionsService,
    | 'grantItem'
    | 'listGrantedPowerRefs'
    | 'listOwnedItems'
    | 'listPowerState'
    | 'preparePower'
    | 'reconcileCharacterCollections'
    | 'setItemLocation'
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
      runtimeCollections?: {
        itemSeeds: Array<{
          path: string;
          kind: string;
          location: OwnedItemLocation;
          assignmentKey?: string;
        }>;
        preparedPowerSeeds: Array<{
          path: string;
          kind: string;
        }>;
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
  runtimeCollections?: DerivedRuntimeCollectionsView;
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
    runtimeCollections: input.runtimeCollections,
    lookup: input.options.advancementDerivedStateLookup
  });
}

function readSeedStringValues(input: unknown) {
  if (typeof input === 'string' && input.trim().length > 0) {
    return [input];
  }

  if (!Array.isArray(input)) {
    return [];
  }

  return input.filter(
    (entry): entry is string => typeof entry === 'string' && entry.trim().length > 0
  );
}

function buildRuntimeCollectionsView(input: {
  characterId: string;
  options: CharacterServiceOptions;
}): DerivedRuntimeCollectionsView | undefined {
  const ownedRuntimeCollections = input.options.ownedRuntimeCollections;

  if (!ownedRuntimeCollections) {
    return undefined;
  }

  const owner = { kind: 'character' as const, id: input.characterId };

  return {
    ownedItems: ownedRuntimeCollections.listOwnedItems(owner).map((item) => ({
      itemRef: item.itemRef,
      location: item.location,
      ...(item.assignmentKey ? { assignmentKey: item.assignmentKey } : {})
    })),
    preparedPowerRefs: ownedRuntimeCollections
      .listPowerState(owner)
      .prepared.map((prepared) => prepared.powerRef)
  };
}

function seedOwnedRuntimeCollectionsFromSheet(input: {
  character: RuntimeCharacterRecord;
  options: CharacterServiceOptions;
}) {
  const ownedRuntimeCollections = input.options.ownedRuntimeCollections;
  const seedConfig = input.options.system.character.runtimeCollections;

  if (!ownedRuntimeCollections || !seedConfig) {
    return false;
  }

  let seeded = false;
  const owner = { kind: 'character' as const, id: input.character.id };

  for (const seed of seedConfig.itemSeeds) {
    for (const itemId of readSeedStringValues(getPointer(input.character.moduleSheet, seed.path))) {
      const granted = ownedRuntimeCollections.grantItem({
        owner,
        itemRef: { kind: seed.kind, id: itemId },
        quantity: 1
      });

      if (seed.location !== 'carried') {
        ownedRuntimeCollections.setItemLocation({
          itemInstanceId: granted.id,
          location: seed.location,
          ...(seed.assignmentKey ? { assignmentKey: seed.assignmentKey } : {})
        });
      }

      seeded = true;
    }
  }

  for (const seed of seedConfig.preparedPowerSeeds) {
    for (const powerId of readSeedStringValues(
      getPointer(input.character.moduleSheet, seed.path)
    )) {
      ownedRuntimeCollections.preparePower({
        owner,
        powerRef: { kind: seed.kind, id: powerId }
      });
      seeded = true;
    }
  }

  return seeded;
}

function mergeCompiledDerivedCache(input: {
  record: RuntimeCharacterRecord;
  compiled?: CompiledCharacterDerivedState | null;
  options: CharacterServiceOptions;
}) {
  const summary = summarizeModuleSheet(input.record, input.options.system.character.mappings);

  return mergeCharacterSummaryIntoDerivedCache({
    derivedCache: input.compiled?.derivedCacheView ?? {},
    summary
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
    persistCompletedDraft(input: { campaignId: string; draft: CharacterCreationDraft }): {
      characterId: string;
      reconciliation: CharacterStateReconciliation;
    } {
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

      let record = {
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

        if (seedOwnedRuntimeCollectionsFromSheet({ character: record, options })) {
          const seededCompiled = compileDerivedStateIfEnabled({
            characterId: record.id,
            sheetVersion: record.sheetVersion,
            moduleSheet: record.moduleSheet,
            runtimeCollections: buildRuntimeCollectionsView({
              characterId: record.id,
              options
            }),
            options
          });

          if (seededCompiled && options.advancementDerivedStateService) {
            record = {
              ...record,
              derivedCache: mergeCompiledDerivedCache({
                record,
                compiled: seededCompiled,
                options
              })
            };
            options.repo.upsert(record);
            options.advancementDerivedStateService.upsert({
              characterId: record.id,
              compiled: seededCompiled
            });
          }
        }

        return options.projectionService.reconcileCharacterState({
          character: record,
          trigger: 'created'
        });
      });

      return { characterId: id, reconciliation };
    },
    importLibraryCharacter(input: { campaignId: string; templateId: string }): {
      characterId: string;
      reconciliation: CharacterStateReconciliation;
    } {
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

      let record = {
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

        if (seedOwnedRuntimeCollectionsFromSheet({ character: record, options })) {
          const seededCompiled = compileDerivedStateIfEnabled({
            characterId: record.id,
            sheetVersion: record.sheetVersion,
            moduleSheet: record.moduleSheet,
            runtimeCollections: buildRuntimeCollectionsView({
              characterId: record.id,
              options
            }),
            options
          });

          if (seededCompiled && options.advancementDerivedStateService) {
            record = {
              ...record,
              derivedCache: mergeCompiledDerivedCache({
                record,
                compiled: seededCompiled,
                options
              })
            };
            options.repo.upsert(record);
            options.advancementDerivedStateService.upsert({
              characterId: record.id,
              compiled: seededCompiled
            });
          }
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
        NonNullable<
          CharacterServiceOptions['ownedRuntimeCollections']
        >['reconcileCharacterCollections']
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
        const collectionReconciliation =
          options.ownedRuntimeCollections?.reconcileCharacterCollections({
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
          });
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
    refreshCharacterProjection(input: {
      campaignId: string;
      characterId: string;
      trigger: 'runtime_collection_mutated' | 'startup';
    }): CharacterStateReconciliation {
      const character = options.repo.get(input.characterId);

      if (!character || character.campaignId !== input.campaignId) {
        throw new Error(`Character not found: ${input.characterId}`);
      }

      const shouldRefreshDerivedCache =
        input.trigger !== 'runtime_collection_mutated' ||
        !!options.system.character.runtimeCollections;
      const compiled = shouldRefreshDerivedCache
        ? compileDerivedStateIfEnabled({
            characterId: character.id,
            sheetVersion: character.sheetVersion,
            moduleSheet: character.moduleSheet,
            runtimeCollections: buildRuntimeCollectionsView({
              characterId: character.id,
              options
            }),
            options
          })
        : null;
      const nextRecord: RuntimeCharacterRecord = compiled
        ? {
            ...character,
            derivedCache: mergeCompiledDerivedCache({
              record: character,
              compiled,
              options
            })
          }
        : character;

      return options.transaction(() => {
        if (compiled && options.advancementDerivedStateService) {
          options.repo.upsert(nextRecord);
          options.advancementDerivedStateService.upsert({
            characterId: nextRecord.id,
            compiled
          });
        }

        return options.projectionService.reconcileCharacterState({
          character: {
            ...nextRecord,
            derivedCache: nextRecord.derivedCache ?? {}
          },
          trigger: input.trigger
        });
      });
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
