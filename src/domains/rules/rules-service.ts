import type { GameDb } from '#infra/db/database.js';
import { parseRulesPack, type ParsedRulesPack, type RulesPack } from './rules-pack.js';
import {
  getCompendiumEntry,
  prepareCompendiumLookupStatements
} from './rules-service/compendium-lookup.js';
import {
  prepareCompendiumSearchStatements,
  searchCompendium
} from './rules-service/compendium-search.js';
import { indexRulesPack, preparePackIndexingStatements } from './rules-service/pack-indexing.js';
import {
  buildPlayBundle,
  preparePlayBundleRecipeStatements,
  type PlayBundleDeps
} from './rules-service/play-bundle.js';
import {
  getRelatedRecords,
  prepareRelationshipStatements,
  type RelatedRecordsDeps
} from './rules-service/related-records.js';
import {
  prepareRulesSectionStatements,
  searchRulesSections
} from './rules-service/rules-sections.js';
import type {
  BuildPlayBundleInput,
  CompendiumLookupInput,
  CompendiumRecord,
  GetRelatedInput,
  PlayBundle,
  RelatedRecordResult,
  RulesSearchOptions,
  RulesSectionResult,
  SearchCompendiumInput
} from './rules-service/types.js';

/**
 * Indexes rules packs into SQLite and answers rules and compendium lookups. Compendium lookups
 * always take the pack id they are scoped to; `search` stays inside a pack when given `packId`.
 */
export function createRulesService(db: GameDb) {
  const indexingStatements = preparePackIndexingStatements(db);
  const sectionStatements = prepareRulesSectionStatements(db);
  const lookupStatements = prepareCompendiumLookupStatements(db);
  const searchStatements = prepareCompendiumSearchStatements(db);
  const relationshipStatements = prepareRelationshipStatements(db);
  const recipeStatements = preparePlayBundleRecipeStatements(db);
  const indexPackTx = db.transaction((pack: ParsedRulesPack) => {
    indexRulesPack(indexingStatements, pack);
  });
  const relatedDeps: RelatedRecordsDeps = {
    ...relationshipStatements,
    getCompendiumById: lookupStatements.getCompendiumById
  };
  const playBundleDeps: PlayBundleDeps = {
    ...recipeStatements,
    getCompendiumById: lookupStatements.getCompendiumById,
    getRuleSectionById: sectionStatements.getRuleSectionById,
    getRelatedRecords: (input) => getRelatedRecords(relatedDeps, input)
  };

  return {
    /** Checks `pack` against the pack schema, then replaces what is indexed for its id. */
    indexPack(pack: RulesPack) {
      indexPackTx(parseRulesPack(pack));
    },
    search(term: string, options: RulesSearchOptions = {}): RulesSectionResult[] {
      return searchRulesSections(sectionStatements, term, options);
    },
    getCompendiumEntry(input: CompendiumLookupInput): CompendiumRecord | null {
      return getCompendiumEntry(lookupStatements, input);
    },
    searchCompendium(input: SearchCompendiumInput): CompendiumRecord[] {
      return searchCompendium(searchStatements, input);
    },
    getRelated(input: GetRelatedInput): RelatedRecordResult[] {
      return getRelatedRecords(relatedDeps, input);
    },
    buildPlayBundle(input: BuildPlayBundleInput): PlayBundle | null {
      return buildPlayBundle(playBundleDeps, input);
    }
  };
}
