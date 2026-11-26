import type { LoadedCompendiumRecordEntry } from '../../rules/definition-loader.js';
import type { LoadedSystemModule, ModuleRule } from '../types.js';

export type LoadedRuleDocument = {
  rule: ModuleRule;
  relativePath: string;
};

type LoadedCompendiumBundle = NonNullable<LoadedSystemModule['compendium']>;

export type LoadedCompendiumValidationBundle = LoadedCompendiumBundle & {
  recordEntries: LoadedCompendiumRecordEntry[];
};

export type CompendiumValidationInput = {
  bundle: LoadedCompendiumValidationBundle;
  definitionsFile: string;
  sourcesFile: string;
  recipeFile: string;
};
