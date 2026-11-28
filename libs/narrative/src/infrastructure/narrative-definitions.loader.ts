import fs from 'node:fs';
import YAML from 'yaml';
import {
  narrativeDefinitionsDocumentSchema,
  type NarrativeDefinitionsDocument
} from '../domain/narrative.types';
import { toErrorMessage, compileJsonSchema } from '@storywarden/shared/util';

function validateDetailSchemas(definitions: NarrativeDefinitionsDocument) {
  for (const [schemaId, schema] of Object.entries(definitions.detailSchemas)) {
    try {
      compileJsonSchema(schema);
    } catch (error) {
      const message = toErrorMessage(error);
      throw new Error(`Invalid detail schema "${schemaId}": ${message}`, { cause: error });
    }
  }
}

export function loadNarrativeDefinitions(filePath: string): NarrativeDefinitionsDocument {
  const parsed: unknown = YAML.parse(fs.readFileSync(filePath, 'utf8'));
  const definitions = narrativeDefinitionsDocumentSchema.parse(parsed);
  validateDetailSchemas(definitions);
  return definitions;
}
