// Public API of the rules library. Code outside libs/rules/ imports only from here.
// It exports the module, its ports (the injection tokens of its repository and of the system
// definitions it reads), the commands and the query other projects dispatch, the data types,
// functions, and the tool class, a provider of the module that play registers. The module binds
// the repository port to `DrizzleRulesRepository`, so it is not exported here; specs import it
// from the `testing` entry point.
export { loadCompendiumBundle } from './infrastructure/compendium.loader';
export type { LoadedCompendiumRecordEntry } from './infrastructure/compendium.loader';
export { RulesSystemSource } from './application/ports/rules-system-source.port';
export type { RulesSystem } from './application/ports/rules-system-source.port';
export { RulesRepository } from './application/ports/rules.repository';
export { IndexRulesPackCommand } from './application/commands/index-rules-pack.command';
export { LookUpRulesCommand } from './application/commands/look-up-rules.command';
export { SearchRulesQuery } from './application/queries/search-rules.query';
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
  RulesSearchInput,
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
