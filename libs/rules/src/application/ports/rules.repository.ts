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
import type { RulesPack } from '../rules-pack';

/**
 * Indexes rules packs and answers rules and compendium lookups. Compendium lookups always take the
 * pack id they are scoped to; `search` stays inside a pack when given `packId`.
 */
export abstract class RulesRepository {
  /** Checks `pack` against the pack schema, then replaces what is indexed for its id. */
  abstract indexPack(pack: RulesPack): void;
  abstract search(term: string, options?: RulesSearchOptions): RulesSectionResult[];
  abstract getCompendiumEntry(input: CompendiumLookupInput): CompendiumRecord | null;
  abstract searchCompendium(input: SearchCompendiumInput): CompendiumRecord[];
  abstract getRelated(input: GetRelatedInput): RelatedRecordResult[];
  abstract buildPlayBundle(input: BuildPlayBundleInput): PlayBundle | null;
}
