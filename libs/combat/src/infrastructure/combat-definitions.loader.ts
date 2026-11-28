import fs from 'node:fs';
import YAML from 'yaml';
import {
  combatDefinitionsDocumentSchema,
  type CombatDefinitionsDocument
} from '../domain/combat.types';

export function loadCombatDefinitions(filePath: string): CombatDefinitionsDocument {
  const parsed: unknown = YAML.parse(fs.readFileSync(filePath, 'utf8'));
  return combatDefinitionsDocumentSchema.parse(parsed);
}
