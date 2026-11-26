import { Ajv, type AnySchema } from 'ajv';
import { creationConfigSchema } from '../../characters/creation-service.js';
import { loadCharacterStateDefinitions } from '../../character-state/definition-loader.js';
import { toErrorMessage } from '../../core/error-message.js';
import type { ModuleDiagnosticsSink } from '../diagnostics.js';
import type { RawModuleManifest } from './manifest.js';
import { resolveReadableModulePath } from './module-paths.js';
import { parseYamlDocument } from './yaml-documents.js';

const ajv = new Ajv({ allErrors: true, strict: true });

function validateCharacterSchemaDocument(
  sink: ModuleDiagnosticsSink,
  characterSchemaPath: string,
  relativePath: string
) {
  try {
    // Ajv rejects documents that are not a JSON Schema; the catch below reports that.
    ajv.compile(parseYamlDocument(characterSchemaPath) as AnySchema);
  } catch (error) {
    sink.fileError(
      'module_character_schema_invalid',
      `Invalid schema.character JSON Schema at ${characterSchemaPath}: ${toErrorMessage(error)}`,
      relativePath
    );
  }
}

function validateCharacterCreationDocument(
  sink: ModuleDiagnosticsSink,
  characterCreationPath: string,
  relativePath: string
) {
  let creationDocument: unknown;

  try {
    creationDocument = parseYamlDocument(characterCreationPath);
  } catch (error) {
    sink.fileError(
      'module_character_creation_invalid',
      `Invalid character.creation YAML at ${characterCreationPath}: ${toErrorMessage(error)}`,
      relativePath
    );
    return;
  }

  try {
    creationConfigSchema.parse(creationDocument);
  } catch (error) {
    sink.fileError(
      'module_character_creation_invalid',
      `Invalid character.creation document at ${characterCreationPath}: ${toErrorMessage(error)}`,
      relativePath
    );
  }
}

/** Resolves and validates `schema.character`, then `character.creation`. */
export function loadCharacterDocumentSections(
  manifest: RawModuleManifest,
  sink: ModuleDiagnosticsSink
) {
  const characterSchemaPath = resolveReadableModulePath(
    sink,
    manifest.schema.character,
    'file',
    'schema.character'
  );

  if (characterSchemaPath) {
    validateCharacterSchemaDocument(sink, characterSchemaPath, manifest.schema.character);
  }

  const characterCreationPath = resolveReadableModulePath(
    sink,
    manifest.character.creation,
    'file',
    'character.creation'
  );

  if (characterCreationPath) {
    validateCharacterCreationDocument(sink, characterCreationPath, manifest.character.creation);
  }

  return { characterSchemaPath, characterCreationPath };
}

/** Resolves `schema.resources` and `schema.effects` and loads them as one character state bundle. */
export function loadCharacterStateSection(
  manifest: RawModuleManifest,
  sink: ModuleDiagnosticsSink
) {
  const resourcesPath = resolveReadableModulePath(
    sink,
    manifest.schema.resources,
    'file',
    'schema.resources'
  );

  const effectsPath = resolveReadableModulePath(
    sink,
    manifest.schema.effects,
    'file',
    'schema.effects'
  );

  if (!resourcesPath || !effectsPath) {
    return null;
  }

  try {
    return loadCharacterStateDefinitions({
      resourcesPath,
      effectsPath
    });
  } catch (error) {
    sink.error({
      code: 'module_character_state_invalid',
      message: `Invalid character state definitions at ${resourcesPath} and ${effectsPath}: ${toErrorMessage(error)}`,
      file: manifest.schema.resources,
      related: [
        {
          file: manifest.schema.effects,
          message: 'Effects schema loaded with the same character state bundle'
        }
      ]
    });
    return null;
  }
}
