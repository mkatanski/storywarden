import type {
  BuildPlayBundleInput,
  CompendiumLookupInput,
  CompendiumRecord,
  GetRelatedInput,
  PlayBundle,
  RelatedRecordResult,
  RulesSearchInput,
  RulesSectionResult,
  SearchCompendiumInput
} from '../../domain/rules-lookup.types';
import type { RulesPack } from '../rules-pack';

/**
 * Indexes rules packs and answers rules and compendium lookups. Every lookup takes the id of the
 * one pack it reads, so no lookup can reach the sections or records of another pack.
 */
export abstract class RulesRepository {
  /** Checks `pack` against the pack schema, then replaces what is indexed for its id. */
  abstract indexPack(pack: RulesPack): void;
  /** The sections of the pack that match the term, best match first. */
  abstract search(input: RulesSearchInput): RulesSectionResult[];
  abstract getCompendiumEntry(input: CompendiumLookupInput): CompendiumRecord | null;
  abstract searchCompendium(input: SearchCompendiumInput): CompendiumRecord[];
  abstract getRelated(input: GetRelatedInput): RelatedRecordResult[];
  abstract buildPlayBundle(input: BuildPlayBundleInput): PlayBundle | null;
}
