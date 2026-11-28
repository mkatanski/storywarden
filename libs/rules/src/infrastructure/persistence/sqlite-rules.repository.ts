import { runInTransaction, type GameDb } from '@storywarden/core/database';
import { parseRulesPack, type RulesPack } from '../../application/rules-pack';
import { CompendiumLookup } from './sqlite-rules-repository/compendium-lookup';
import { CompendiumSearch } from './sqlite-rules-repository/compendium-search';
import { PackIndexer } from './sqlite-rules-repository/pack-indexing';
import { PlayBundleBuilder } from './sqlite-rules-repository/play-bundle';
import { RelatedRecords } from './sqlite-rules-repository/related-records';
import { RulesSections } from './sqlite-rules-repository/rules-sections';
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
} from './sqlite-rules-repository/types';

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
} from './sqlite-rules-repository/types';

/**
 * Indexes rules packs into SQLite and answers rules and compendium lookups. Compendium lookups
 * always take the pack id they are scoped to; `search` stays inside a pack when given `packId`.
 */
export interface RulesService {
  /** Checks `pack` against the pack schema, then replaces what is indexed for its id. */
  indexPack(pack: RulesPack): void;
  search(term: string, options?: RulesSearchOptions): RulesSectionResult[];
  getCompendiumEntry(input: CompendiumLookupInput): CompendiumRecord | null;
  searchCompendium(input: SearchCompendiumInput): CompendiumRecord[];
  getRelated(input: GetRelatedInput): RelatedRecordResult[];
  buildPlayBundle(input: BuildPlayBundleInput): PlayBundle | null;
}

export class SqliteRulesService implements RulesService {
  private readonly indexer: PackIndexer;
  private readonly sections: RulesSections;
  private readonly lookup: CompendiumLookup;
  private readonly compendiumSearch: CompendiumSearch;
  private readonly related: RelatedRecords;
  private readonly playBundles: PlayBundleBuilder;

  constructor(private readonly db: GameDb) {
    this.indexer = new PackIndexer(db);
    this.sections = new RulesSections(db);
    this.lookup = new CompendiumLookup(db);
    this.compendiumSearch = new CompendiumSearch(db);
    this.related = new RelatedRecords(db, this.lookup);
    this.playBundles = new PlayBundleBuilder({
      db,
      lookup: this.lookup,
      sections: this.sections,
      related: this.related
    });
  }

  indexPack(pack: RulesPack): void {
    const parsed = parseRulesPack(pack);

    runInTransaction(this.db, () => {
      this.indexer.index(parsed);
    });
  }

  search(term: string, options: RulesSearchOptions = {}): RulesSectionResult[] {
    return this.sections.search(term, options);
  }

  getCompendiumEntry(input: CompendiumLookupInput): CompendiumRecord | null {
    return this.lookup.getEntry(input);
  }

  searchCompendium(input: SearchCompendiumInput): CompendiumRecord[] {
    return this.compendiumSearch.search(input);
  }

  getRelated(input: GetRelatedInput): RelatedRecordResult[] {
    return this.related.get(input);
  }

  buildPlayBundle(input: BuildPlayBundleInput): PlayBundle | null {
    return this.playBundles.build(input);
  }
}
