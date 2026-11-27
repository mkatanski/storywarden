import fs from 'node:fs';
import type { createCharacterSchemaValidator } from '#domains/actors/characters/schema-validator.js';
import { toErrorMessage } from '#shared/error-message.js';
import type { ModuleDiagnostic } from '../diagnostics.js';
import { addExampleDiagnostic } from './example-diagnostics.js';
import { loadModuleExampleEntries } from './loading.js';
import { validateExampleReferences } from './references.js';
import type { ModuleExample } from './schemas.js';
import type { ExampleIdentity, ExampleKnownIds } from './types.js';

type ExampleSheetValidator = Pick<ReturnType<typeof createCharacterSchemaValidator>, 'validate'>;

type ExampleSheetValidation = {
  identity: ExampleIdentity;
  characterSchemaValidator?: ExampleSheetValidator;
  diagnostics: ModuleDiagnostic[];
};

function validateExampleSheet(
  input: ExampleSheetValidation,
  example: ModuleExample,
  fileName: string
) {
  if (!input.characterSchemaValidator) {
    return;
  }

  const validateSheet = (sheet: unknown, sheetPath: string) => {
    try {
      input.characterSchemaValidator?.validate(sheet);
    } catch (error) {
      addExampleDiagnostic(
        input.diagnostics,
        input.identity,
        fileName,
        toErrorMessage(error),
        sheetPath
      );
    }
  };

  example.characters.forEach((character, index) => {
    validateSheet(character.moduleSheet, `characters[${index}].moduleSheet`);
  });

  if (example.kind === 'character') {
    validateSheet(example.request.sheet, 'request.sheet');
  }
}

export function validateModuleExamples(input: {
  identity: ExampleIdentity;
  knownIds?: ExampleKnownIds;
  examplesDir: string;
  characterSchemaValidator?: ExampleSheetValidator;
}): ModuleDiagnostic[] {
  if (!fs.existsSync(input.examplesDir)) {
    return [];
  }

  const diagnostics: ModuleDiagnostic[] = [];
  const sheetValidation: ExampleSheetValidation = {
    identity: input.identity,
    characterSchemaValidator: input.characterSchemaValidator,
    diagnostics
  };

  for (const entry of loadModuleExampleEntries(input.examplesDir)) {
    if (!entry.ok) {
      addExampleDiagnostic(diagnostics, input.identity, entry.fileName, entry.errorMessage);
      continue;
    }

    validateExampleSheet(sheetValidation, entry.value, entry.fileName);

    if (input.knownIds) {
      diagnostics.push(
        ...validateExampleReferences({
          identity: input.identity,
          knownIds: input.knownIds,
          example: entry.value,
          fileName: entry.fileName
        })
      );
    }
  }

  return diagnostics;
}
