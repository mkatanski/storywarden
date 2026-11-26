import type { z } from 'zod';
import type { PackScopedRef } from '../../capabilities/types.js';
import type { GameDb } from '../../db/database.js';
import type {
  compendiumRecordSchema,
  facetValueSchema,
  playBundleRecipeSchema,
  relationshipEdgeSchema,
  rulesSectionSchema,
  sourceAttributionSchema
} from '../types.js';

export type PreparedStatement = ReturnType<GameDb['prepare']>;

export type { PackScopedRef };

export type SourceAttribution = z.infer<typeof sourceAttributionSchema>;

export type FacetValue = z.infer<typeof facetValueSchema>;

export type RelationshipEdge = z.infer<typeof relationshipEdgeSchema>;

export type RulesSectionResult = {
  packId: string;
  sectionId: string;
  title: string;
  text: string;
};

export type RulesSectionRecord = z.infer<typeof rulesSectionSchema>;

export type CompendiumRecord = z.infer<typeof compendiumRecordSchema>;

export type CompendiumRelationship = {
  kind: string;
  source: PackScopedRef;
  target: PackScopedRef;
  qualifiers: FacetValue[];
};

export type RulesSearchOptions = {
  packId?: string;
};

export type CompendiumLookupInput = {
  packId: string;
  kind: string;
  idOrName: string;
};

export type CompendiumFilter = {
  key: string;
  equals: string | number | boolean;
};

export type SearchCompendiumInput = {
  packId: string;
  kind: string;
  query?: string;
  filters?: CompendiumFilter[];
};

export type GetRelatedInput = {
  packId: string;
  ref: PackScopedRef;
  direction?: 'outbound' | 'reverse';
  relationshipKinds?: string[];
  targetKinds?: string[];
  limit?: number;
};

export type RelatedRecordResult = {
  relationship: CompendiumRelationship;
  record: CompendiumRecord;
};

export type PlayBundleRecipe = z.infer<typeof playBundleRecipeSchema>;

export type BuildPlayBundleInput = {
  packId: string;
  recipeId: string;
  focusRefs: PackScopedRef[];
};

export type PlayBundle = {
  recipeId: string;
  focusRefs: PackScopedRef[];
  records: CompendiumRecord[];
  rulesSections: RulesSectionRecord[];
  relationships: CompendiumRelationship[];
};
