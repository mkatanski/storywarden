import fs from 'node:fs';
import YAML from 'yaml';
import { creationConfigSchema, type CreationConfig } from '../domain/character-creation.types';

/** Reads the creation config at `creationPath` and checks it against `creationConfigSchema`. */
export function loadCharacterCreationConfig(creationPath: string): CreationConfig {
  return creationConfigSchema.parse(YAML.parse(fs.readFileSync(creationPath, 'utf8')));
}
