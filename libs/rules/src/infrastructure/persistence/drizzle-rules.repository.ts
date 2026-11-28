import { Injectable } from '@nestjs/common';
import { GameDatabase, runInTransaction, type GameDb } from '@storywarden/core/database';
import { parseRulesPack, type RulesPack } from '../../application/rules-pack';
import { RulesRepository } from '../../application/ports/rules.repository';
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
} from '../../domain/rules-lookup.types';
import { CompendiumLookup } from './sqlite-rules-repository/compendium-lookup';
import { CompendiumSearch } from './sqlite-rules-repository/compendium-search';
import { PackIndexer } from './sqlite-rules-repository/pack-indexing';
import { PlayBundleBuilder } from './sqlite-rules-repository/play-bundle';
import { RelatedRecords } from './sqlite-rules-repository/related-records';
import { RulesSections } from './sqlite-rules-repository/rules-sections';

/** The rules and compendium index of every pack, in SQLite with FTS5 for text search. */
@Injectable()
export class SqliteRulesRepository extends RulesRepository {
  private readonly db: GameDb;
  private readonly indexer: PackIndexer;
  private readonly sections: RulesSections;
  private readonly lookup: CompendiumLookup;
  private readonly compendiumSearch: CompendiumSearch;
  private readonly related: RelatedRecords;
  private readonly playBundles: PlayBundleBuilder;

  constructor(database: GameDatabase) {
    super();
    this.db = database.connection;
    this.indexer = new PackIndexer(this.db);
    this.sections = new RulesSections(this.db);
    this.lookup = new CompendiumLookup(this.db);
    this.compendiumSearch = new CompendiumSearch(this.db);
    this.related = new RelatedRecords(this.db, this.lookup);
    this.playBundles = new PlayBundleBuilder({
      db: this.db,
      lookup: this.lookup,
      sections: this.sections,
      related: this.related
    });
  }

  override indexPack(pack: RulesPack): void {
    const parsed = parseRulesPack(pack);

    runInTransaction(this.db, () => {
      this.indexer.index(parsed);
    });
  }

  override search(term: string, options: RulesSearchOptions = {}): RulesSectionResult[] {
    return this.sections.search(term, options);
  }

  override getCompendiumEntry(input: CompendiumLookupInput): CompendiumRecord | null {
    return this.lookup.getEntry(input);
  }

  override searchCompendium(input: SearchCompendiumInput): CompendiumRecord[] {
    return this.compendiumSearch.search(input);
  }

  override getRelated(input: GetRelatedInput): RelatedRecordResult[] {
    return this.related.get(input);
  }

  override buildPlayBundle(input: BuildPlayBundleInput): PlayBundle | null {
    return this.playBundles.build(input);
  }
}
