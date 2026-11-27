import type { LoadedCompendiumRecordEntry } from '#domains/rules/definition-loader.js';
import type { LoadedSystemModule, ModuleRule } from '../types.js';

export type LoadedRuleDocument = {
  rule: ModuleRule;
  relativePath: string;
};

type LoadedCompendiumBundle = NonNullable<LoadedSystemModule['compendium']>;

/**
 * A compendium as module validation sees it: the records are still the authored ones, whose
 * `linkedRules` may hold any pack-scoped ref until validation has checked them.
 */
export type LoadedCompendiumValidationBundle = Omit<LoadedCompendiumBundle, 'records'> & {
  records: LoadedCompendiumRecordEntry['record'][];
  recordEntries: LoadedCompendiumRecordEntry[];
};

export type CompendiumValidationInput = {
  bundle: LoadedCompendiumValidationBundle;
  definitionsFile: string;
  sourcesFile: string;
  recipeFile: string;
};
