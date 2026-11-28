import type { z } from 'zod';
import type {
  compendiumDefinitionsDocumentSchema,
  compendiumRecordSchema,
  playBundleRecipeSchema,
  rulesSectionSchema
} from '../../domain/rules.types';

/**
 * What the rules context reads from a system module: the parts `createRulesPackFromModule` builds a
 * pack from. game-systems imports rules, so rules owns this shape: a loaded module matches it, and
 * rules does not depend on the module loader's types.
 */
export interface RulesSystem {
  id: string;
  version: string;
  rules: z.infer<typeof rulesSectionSchema>[];
  compendium?: {
    definitions: z.infer<typeof compendiumDefinitionsDocumentSchema>;
    records: z.infer<typeof compendiumRecordSchema>[];
    recipes: z.infer<typeof playBundleRecipeSchema>[];
  };
}
