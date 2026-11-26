import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import type { CharacterCreationDraft } from '../creation-types.js';
import {
  buildBundledTemplateCharacterPath,
  buildLibraryCharacterPath,
  readYamlFile
} from '../files.js';
import { mergeCharacterSummaryIntoDerivedCache, summarizeModuleSheet } from '../summary.js';
import {
  buildRuntimeCollectionsView,
  compileDerivedStateIfEnabled,
  mergeCompiledDerivedCache
} from './derived-state.js';
import { seedOwnedRuntimeCollectionsFromSheet } from './runtime-collection-seeds.js';
import type {
  CharacterPersistenceDeps,
  CharacterSchemaValidator,
  CharacterServiceOptions,
  NewCharacterResult
} from './types.js';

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

/**
 * Writes a new player character at sheet version 1, seeds its runtime collections from
 * the sheet and reconciles its runtime state, all in one transaction.
 */
function persistNewCharacter(
  options: CharacterPersistenceDeps,
  input: {
    id: string;
    campaignId: string;
    moduleSheet: Record<string, unknown>;
    sourceLibraryId?: string;
    trigger: 'created' | 'imported';
  }
): NewCharacterResult {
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
    ...libraryOrigin,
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
      trigger: input.trigger
    });
  });

  return { characterId: id, reconciliation };
}

export function persistCompletedDraft(
  options: CharacterPersistenceDeps,
  validator: CharacterSchemaValidator,
  input: { campaignId: string; draft: CharacterCreationDraft }
): NewCharacterResult {
  const id = randomUUID();
  const moduleSheet = validator.validate(input.draft.sheet);

  return persistNewCharacter(options, {
    id,
    campaignId: input.campaignId,
    moduleSheet,
    trigger: 'created'
  });
}

/** Copies a template from the system's bundled templates or the data library. */
export function importLibraryCharacter(
  options: CharacterPersistenceDeps & Pick<CharacterServiceOptions, 'dataDir'>,
  validator: CharacterSchemaValidator,
  input: { campaignId: string; templateId: string }
): NewCharacterResult {
  const filePath = resolveTemplatePath(options, input.templateId);
  const moduleSheet = validator.validate(readYamlFile(filePath));
  const id = randomUUID();

  return persistNewCharacter(options, {
    id,
    campaignId: input.campaignId,
    moduleSheet,
    sourceLibraryId: input.templateId,
    trigger: 'imported'
  });
}
