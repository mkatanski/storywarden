import fs from 'node:fs';
import { Ajv } from 'ajv';
import YAML from 'yaml';
import {
  narrativeDefinitionsDocumentSchema,
  type NarrativeDefinitionsDocument
} from './types.js';

function validateDetailSchemas(definitions: NarrativeDefinitionsDocument) {
  const ajv = new Ajv({
    allErrors: true,
    strict: true
  });

  for (const [schemaId, schema] of Object.entries(definitions.detailSchemas)) {
    try {
      ajv.compile(schema);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`Invalid detail schema "${schemaId}": ${message}`);
    }
  }
}

export function loadNarrativeDefinitions(
  filePath: string
): NarrativeDefinitionsDocument {
  const parsed = YAML.parse(fs.readFileSync(filePath, 'utf8'));
  const definitions = narrativeDefinitionsDocumentSchema.parse(parsed);
  validateDetailSchemas(definitions);
  return definitions;
}
