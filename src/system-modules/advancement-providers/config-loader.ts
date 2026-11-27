import fs from 'node:fs';
import YAML from 'yaml';
import {
  advancementDerivedActorStateConfigSchema,
  type AdvancementDerivedActorStateConfig
} from '#domains/actors/advancement/types.js';

export function loadAdvancementDerivedActorStateConfig(
  filePath: string
): AdvancementDerivedActorStateConfig {
  const parsed: unknown = YAML.parse(fs.readFileSync(filePath, 'utf8'));
  return advancementDerivedActorStateConfigSchema.parse(parsed);
}
