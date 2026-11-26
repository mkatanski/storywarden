import type {
  CompendiumRecord,
  CompendiumRelationship,
  FacetValue,
  PackScopedRef,
  PlayBundleRecipe,
  RelationshipEdge,
  RulesSectionRecord,
  SourceAttribution
} from './types.js';

export type RulesSectionRow = {
  id: string;
  title: string;
  summary: string | null;
  text: string;
  sectionType: string | null;
  tagsJson: string;
  linkedRulesJson: string;
  relationshipsJson: string;
  sourceJson: string;
};

export type CompendiumRecordRow = {
  kind: string;
  id: string;
  name: string;
  aliasesJson: string;
  summary: string;
  text: string | null;
  tagsJson: string;
  facetsJson: string;
  linkedRulesJson: string;
  relationshipsJson: string;
  sourceJson: string;
  dataJson: string;
};

export type CompendiumRelationshipRow = {
  relationshipKind: string;
  sourceKind: string;
  sourceId: string;
  targetKind: string;
  targetId: string;
  qualifiersJson: string;
};

export type PlayBundleRecipeRow = {
  id: string;
  seedKindsJson: string;
  includeDirectLinkedRules: number;
  relationshipKindsJson: string;
  allowFollowupHop: number;
  maxRecords: number;
  maxRulesSections: number;
  maxRelationships: number;
};

export function materializeRulesSection(row: RulesSectionRow): RulesSectionRecord {
  return {
    id: row.id,
    title: row.title,
    ...(row.summary ? { summary: row.summary } : {}),
    text: row.text,
    ...(row.sectionType ? { sectionType: row.sectionType } : {}),
    tags: JSON.parse(row.tagsJson) as string[],
    linkedRules: JSON.parse(row.linkedRulesJson) as PackScopedRef[],
    relationships: JSON.parse(row.relationshipsJson) as RelationshipEdge[],
    source: JSON.parse(row.sourceJson) as SourceAttribution[]
  };
}

export function materializeRecord(row: CompendiumRecordRow): CompendiumRecord {
  return {
    kind: row.kind,
    id: row.id,
    name: row.name,
    aliases: JSON.parse(row.aliasesJson) as string[],
    summary: row.summary,
    ...(row.text ? { text: row.text } : {}),
    tags: JSON.parse(row.tagsJson) as string[],
    facets: JSON.parse(row.facetsJson) as FacetValue[],
    linkedRules: JSON.parse(row.linkedRulesJson) as PackScopedRef[],
    relationships: JSON.parse(row.relationshipsJson) as RelationshipEdge[],
    source: JSON.parse(row.sourceJson) as SourceAttribution[],
    data: JSON.parse(row.dataJson) as unknown
  };
}

export function materializeRelationship(row: CompendiumRelationshipRow): CompendiumRelationship {
  return {
    kind: row.relationshipKind,
    source: { kind: row.sourceKind, id: row.sourceId },
    target: { kind: row.targetKind, id: row.targetId },
    qualifiers: JSON.parse(row.qualifiersJson) as FacetValue[]
  };
}

export function materializeRecipe(row: PlayBundleRecipeRow): PlayBundleRecipe {
  return {
    id: row.id,
    seedKinds: JSON.parse(row.seedKindsJson) as string[],
    includeDirectLinkedRules: Boolean(row.includeDirectLinkedRules),
    relationshipKinds: JSON.parse(row.relationshipKindsJson) as string[],
    allowFollowupHop: Boolean(row.allowFollowupHop),
    maxRecords: row.maxRecords,
    maxRulesSections: row.maxRulesSections,
    maxRelationships: row.maxRelationships
  };
}
