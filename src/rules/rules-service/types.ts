import type { GameDb } from '../../db/database.js';

export type PreparedStatement = ReturnType<GameDb['prepare']>;

export type PackScopedRef = {
  kind: string;
  id: string;
};

export type SourceAttribution = {
  sourceId: string;
  citation: string;
  locator?: string;
  excerptRef?: string;
};

export type FacetValue =
  | { key: string; type: 'string'; value: string }
  | { key: string; type: 'string[]'; values: string[] }
  | { key: string; type: 'number'; value: number }
  | { key: string; type: 'boolean'; value: boolean };

export type RelationshipEdge = {
  kind: string;
  target: PackScopedRef;
  qualifiers: FacetValue[];
};

export type RulesSectionResult = {
  packId: string;
  sectionId: string;
  title: string;
  text: string;
};

export type RulesSectionRecord = {
  id: string;
  title: string;
  summary?: string;
  text: string;
  sectionType?: string;
  tags: string[];
  linkedRules: PackScopedRef[];
  relationships: RelationshipEdge[];
  source: SourceAttribution[];
};

export type CompendiumRecord = {
  kind: string;
  id: string;
  name: string;
  aliases: string[];
  summary: string;
  text?: string;
  tags: string[];
  facets: FacetValue[];
  linkedRules: PackScopedRef[];
  relationships: RelationshipEdge[];
  source: SourceAttribution[];
  data: unknown;
};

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

export type PlayBundleRecipe = {
  id: string;
  seedKinds: string[];
  includeDirectLinkedRules: boolean;
  relationshipKinds: string[];
  allowFollowupHop: boolean;
  maxRecords: number;
  maxRulesSections: number;
  maxRelationships: number;
};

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
