// Public API of the rules domain. Code outside src/domains/rules/ imports only from here.
export { loadCompendiumBundle } from './definition-loader.js';
export type { LoadedCompendiumRecordEntry } from './definition-loader.js';
export { createRulesPackFromModule } from './rules-pack.js';
export { createRulesService } from './rules-service.js';
export {
  LINKED_RULE_KIND,
  authoredRulesSectionSchema,
  compendiumDefinitionsDocumentSchema,
  compendiumRecordSchema,
  packScopedRefSchema,
  playBundleRecipeSchema,
  rulesSectionSchema,
  sourceCatalogDocumentSchema
} from './types.js';
export type {
  PackScopedRef,
  authoredCompendiumRecordSchema,
  relationshipEdgeSchema,
  relationshipKindDefinitionSchema
} from './types.js';
