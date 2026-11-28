import type { z } from 'zod';
import type {
  compendiumDefinitionsDocumentSchema,
  compendiumRecordSchema,
  playBundleRecipeSchema,
  rulesSectionSchema
} from '../../domain/rules.types';

/**
 * The parts of a loaded system module that `createRulesPackFromModule` reads. The game-system
 * domain imports rules, so rules owns this port: a loaded module matches it by shape, and the
 * rules domain does not depend on the module loader's types.
 */
export interface RulesPackSource {
  id: string;
  version: string;
  rules: z.infer<typeof rulesSectionSchema>[];
  compendium?: {
    definitions: z.infer<typeof compendiumDefinitionsDocumentSchema>;
    records: z.infer<typeof compendiumRecordSchema>[];
    recipes: z.infer<typeof playBundleRecipeSchema>[];
  };
}
