// Public API of the rules library. Code outside libs/rules/ imports only from here.
// It exports the module, the interfaces, the port and data types, functions, and the tool class
// that play's tools module builds. Only the module constructs `SqliteRulesService`, so it is not
// exported here; specs import it from the `testing` entry point.
export { loadCompendiumBundle } from './infrastructure/compendium.loader';
export type { LoadedCompendiumRecordEntry } from './infrastructure/compendium.loader';
export type { RulesPackSource } from './application/ports/rules-system-source.port';
export { createRulesPackFromModule } from './application/rules-pack';
export type { RulesPack } from './application/rules-pack';
export { RulesModule } from './rules.module';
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
} from './infrastructure/persistence/sqlite-rules.repository';
export {
  LINKED_RULE_KIND,
  authoredRulesSectionSchema,
  compendiumDefinitionsDocumentSchema,
  compendiumRecordSchema,
  packScopedRefSchema,
  playBundleRecipeSchema,
  rulesSectionSchema,
  sourceCatalogDocumentSchema
} from './domain/rules.types';
export type {
  PackScopedRef,
  authoredCompendiumRecordSchema,
  relationshipEdgeSchema,
  relationshipKindDefinitionSchema
} from './domain/rules.types';
export { RulesTools } from './presenters/mcp/rules.tools';
