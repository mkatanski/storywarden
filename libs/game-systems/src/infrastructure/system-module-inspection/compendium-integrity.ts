import type { z } from 'zod';
import type { playBundleRecipeSchema } from '@storywarden/rules';
import type { ModuleDiagnosticsSink } from '../../domain/module-diagnostics';
import { indexCompendiumBundle } from './compendium-index';
import {
  validateCompendiumRecord,
  type CompendiumIntegrityContext,
  type CompendiumRecordLocation
} from './compendium-record-integrity';
import type { LoadedCompendiumValidationBundle } from './types';

type PlayBundleRecipe = z.infer<typeof playBundleRecipeSchema>;

function recordLocation(
  compendium: LoadedCompendiumValidationBundle,
  definitionsFile: string,
  recordIndex: number
): CompendiumRecordLocation {
  const entry = compendium.recordEntries.at(recordIndex);

  return {
    file: entry?.sourceFile ?? definitionsFile,
    recordIndex: entry?.recordIndex ?? recordIndex
  };
}

function addCompendiumRecordDuplicateIssue(
  sink: ModuleDiagnosticsSink,
  duplicate: {
    ref: string;
    file: string;
    recordIndex: number;
  },
  first: CompendiumRecordLocation
) {
  sink.error({
    code: 'module_compendium_invalid',
    message: `Duplicate compendium record id "${duplicate.ref}"`,
    file: duplicate.file,
    path: `records[${duplicate.recordIndex}].id`,
    related: [
      {
        file: first.file,
        path: `records[${first.recordIndex}].id`,
        message: 'First declaration'
      }
    ]
  });
}

function reportDuplicateRecords(
  sink: ModuleDiagnosticsSink,
  compendium: LoadedCompendiumValidationBundle,
  locations: CompendiumRecordLocation[]
) {
  const seenRecordRefs = new Map<string, CompendiumRecordLocation>();

  compendium.records.forEach((record, recordIndex) => {
    const location = locations[recordIndex];
    const recordRef = `${record.kind}:${record.id}`;
    const firstDeclaration = seenRecordRefs.get(recordRef);

    if (firstDeclaration) {
      addCompendiumRecordDuplicateIssue(
        sink,
        {
          ref: recordRef,
          file: location.file,
          recordIndex: location.recordIndex
        },
        firstDeclaration
      );
      return;
    }

    seenRecordRefs.set(recordRef, location);
  });
}

function addCompendiumRecipeDuplicateIssue(
  sink: ModuleDiagnosticsSink,
  recipeFile: string,
  duplicate: {
    id: string;
    recipeIndex: number;
  },
  first: {
    recipeIndex: number;
  }
) {
  sink.error({
    code: 'module_compendium_invalid',
    message: `Duplicate play bundle recipe id "${duplicate.id}"`,
    file: recipeFile,
    path: `recipes[${duplicate.recipeIndex}].id`,
    related: [
      {
        file: recipeFile,
        path: `recipes[${first.recipeIndex}].id`,
        message: 'First declaration'
      }
    ]
  });
}

function validateRecipeKinds(
  context: CompendiumIntegrityContext,
  recipe: PlayBundleRecipe,
  recipeIndex: number
) {
  const { sink, index, definitionsFile, recipeFile } = context;

  recipe.seedKinds.forEach((seedKind, seedKindIndex) => {
    if (index.declaredKinds.has(seedKind)) {
      return;
    }

    sink.error({
      code: 'module_compendium_invalid',
      message: `Recipe "${recipe.id}" references undeclared seed kind "${seedKind}"`,
      file: recipeFile,
      path: `recipes[${recipeIndex}].seedKinds[${seedKindIndex}]`,
      related: [
        {
          file: definitionsFile,
          message: 'Declared compendium kinds are defined here'
        }
      ]
    });
  });

  recipe.relationshipKinds.forEach((relationshipKind, relationshipKindIndex) => {
    if (index.declaredRelationshipKinds.has(relationshipKind)) {
      return;
    }

    sink.error({
      code: 'module_compendium_invalid',
      message: `Recipe "${recipe.id}" references undeclared relationship kind "${relationshipKind}"`,
      file: recipeFile,
      path: `recipes[${recipeIndex}].relationshipKinds[${relationshipKindIndex}]`,
      related: [
        {
          file: definitionsFile,
          message: 'Declared relationship kinds are defined here'
        }
      ]
    });
  });
}

function validateRecipes(
  context: CompendiumIntegrityContext,
  compendium: LoadedCompendiumValidationBundle
) {
  const seenRecipeIds = new Map<string, { recipeIndex: number }>();

  compendium.recipes.forEach((recipe, recipeIndex) => {
    const firstRecipe = seenRecipeIds.get(recipe.id);

    if (firstRecipe) {
      addCompendiumRecipeDuplicateIssue(
        context.sink,
        context.recipeFile,
        {
          id: recipe.id,
          recipeIndex
        },
        firstRecipe
      );
    } else {
      seenRecipeIds.set(recipe.id, { recipeIndex });
    }

    validateRecipeKinds(context, recipe, recipeIndex);
  });
}

/**
 * Cross-checks a loaded compendium: duplicate record ids first, then every record against the
 * declared kinds, sources, rules and relationship kinds, then the play bundle recipes.
 */
export function validateLoadedCompendiumIntegrity(input: {
  sink: ModuleDiagnosticsSink;
  compendium: LoadedCompendiumValidationBundle;
  ruleIds: Set<string>;
  definitionsFile: string;
  sourcesFile: string;
  recipeFile: string;
}) {
  const { sink, compendium, ruleIds, definitionsFile, sourcesFile, recipeFile } = input;
  const context: CompendiumIntegrityContext = {
    sink,
    index: indexCompendiumBundle(compendium),
    ruleIds,
    definitionsFile,
    sourcesFile,
    recipeFile
  };
  const locations = compendium.records.map((_record, recordIndex) =>
    recordLocation(compendium, definitionsFile, recordIndex)
  );

  reportDuplicateRecords(sink, compendium, locations);

  compendium.records.forEach((record, recordIndex) => {
    validateCompendiumRecord(context, record, locations[recordIndex]);
  });

  validateRecipes(context, compendium);
}
