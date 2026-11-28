// Public API of the rules library. Code outside libs/rules/ imports only from here.
// It exports the module, its port (the injection token of its repository), the data types,
// functions, and the tool class that play's tools module builds. The module binds the port to
// `SqliteRulesRepository`, so it is not exported here; specs import it from the `testing` entry
// point.
export { loadCompendiumBundle } from './infrastructure/compendium.loader';
export type { LoadedCompendiumRecordEntry } from './infrastructure/compendium.loader';
export type { RulesSystem } from './application/ports/rules-system-source.port';
export { RulesRepository } from './application/ports/rules.repository';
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
  SearchCompendiumInput
} from './domain/rules-lookup.types';
export {
  LINKED_RULE_KIND,
  authoredRulesSectionSchema,
  compendiumDefinitionsDocumentSchema,
  compendiumRecordSchema,
  playBundleRecipeSchema,
  rulesSectionSchema,
  sourceCatalogDocumentSchema
} from './domain/rules.types';
export type {
  authoredCompendiumRecordSchema,
  relationshipEdgeSchema,
  relationshipKindDefinitionSchema
} from './domain/rules.types';
export { RulesTools } from './presenters/mcp/rules.tools';
