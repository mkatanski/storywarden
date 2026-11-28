import fs from 'node:fs';
import YAML from 'yaml';
import {
  cadenceDefinitionsDocumentSchema,
  type CadenceDefinitionsDocument
} from '../domain/combat.types';

export function loadCadenceDefinitions(filePath: string): CadenceDefinitionsDocument {
  const parsed: unknown = YAML.parse(fs.readFileSync(filePath, 'utf8'));
  return cadenceDefinitionsDocumentSchema.parse(parsed);
}
