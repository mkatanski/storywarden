import type { z } from 'zod';
import type { PackScopedRef } from '@storywarden/shared/domain';
import type {
  compendiumRecordSchema,
  facetValueSchema,
  playBundleRecipeSchema,
  relationshipEdgeSchema,
  rulesSectionSchema,
  sourceAttributionSchema
} from './rules.types';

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

/**
 * A full-text search of the rules sections of one pack. The pack id is required: a search never
 * reads another pack's sections, so rules lookups stay scoped to the campaign's pinned module.
 */
export type RulesSearchInput = {
  packId: string;
  term: string;
};

/** A compendium record of one kind, named by its id, its name or an alias. */
export type CompendiumLookupRequest = {
  kind: string;
  idOrName: string;
};

export type CompendiumLookupInput = CompendiumLookupRequest & {
  packId: string;
};

export type CompendiumFilter = {
  key: string;
  equals: string | number | boolean;
};

/** The compendium records of one kind that match a text query and every facet filter. */
export type SearchCompendiumRequest = {
  kind: string;
  query?: string;
  filters?: CompendiumFilter[];
};

export type SearchCompendiumInput = SearchCompendiumRequest & {
  packId: string;
};

/** The records related to `ref`, following its relationships out of it or into it. */
export type GetRelatedRequest = {
  ref: PackScopedRef;
  direction?: 'outbound' | 'reverse';
  relationshipKinds?: string[];
  targetKinds?: string[];
  limit?: number;
};

export type GetRelatedInput = GetRelatedRequest & {
  packId: string;
};

export type RelatedRecordResult = {
  relationship: CompendiumRelationship;
  record: CompendiumRecord;
};

export type PlayBundleRecipe = z.infer<typeof playBundleRecipeSchema>;

/** A play bundle built by the recipe `recipeId` around the focus refs. */
export type PlayBundleRequest = {
  recipeId: string;
  focusRefs: PackScopedRef[];
};

export type BuildPlayBundleInput = PlayBundleRequest & {
  packId: string;
};

export type PlayBundle = {
  recipeId: string;
  focusRefs: PackScopedRef[];
  records: CompendiumRecord[];
  rulesSections: RulesSectionRecord[];
  relationships: CompendiumRelationship[];
};
