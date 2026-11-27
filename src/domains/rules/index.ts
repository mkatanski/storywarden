// Public API of the rules domain. Code outside src/domains/rules/ imports only from here.
// It exports the interfaces, the port and data types, and functions. `SqliteRulesService` is
// constructed only through the `createRulesService` migration wrapper, so it is not exported.
export { loadCompendiumBundle } from './definition-loader.js';
export type { LoadedCompendiumRecordEntry } from './definition-loader.js';
export type { RulesPackSource } from './ports.js';
export { createRulesPackFromModule } from './rules-pack.js';
export type { RulesPack } from './rules-pack.js';
export { createRulesService } from './rules-service.js';
export type {
  BuildPlayBundleInput,
  CompendiumFilter,
  CompendiumLookupInput,
  CompendiumRecord,
  CompendiumRelationship,
  GetRelatedInput,
  PlayBundle,
  RelatedRecordResult,
  RulesSearchOptions,
  RulesSectionRecord,
  RulesSectionResult,
  RulesService,
  SearchCompendiumInput
} from './rules-service.js';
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
