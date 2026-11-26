import type { GameDb } from '../../db/database.js';
import { prepareRowQuery, type RowQuery } from '../../db/row-query.js';
import {
  materializeRecipe,
  materializeRecord,
  materializeRulesSection,
  playBundleRecipeRowSchema,
  type CompendiumRecordRow,
  type PlayBundleRecipeRow,
  type RulesSectionRow
} from './rows.js';
import type {
  BuildPlayBundleInput,
  CompendiumRecord,
  CompendiumRelationship,
  GetRelatedInput,
  PackScopedRef,
  PlayBundle,
  PlayBundleRecipe,
  RelatedRecordResult,
  RulesSectionRecord
} from './types.js';

export type PlayBundleDeps = {
  getPlayBundleRecipe: RowQuery<PlayBundleRecipeRow>;
  getCompendiumById: RowQuery<CompendiumRecordRow>;
  getRuleSectionById: RowQuery<RulesSectionRow>;
  getRelatedRecords: (input: GetRelatedInput) => RelatedRecordResult[];
};

/** What one `buildPlayBundle` call has collected so far, shared by its collection steps. */
type PlayBundleState = {
  packId: string;
  recipe: PlayBundleRecipe;
  seenRecordKeys: Set<string>;
  seenRuleSectionIds: Set<string>;
  seenRelationshipKeys: Set<string>;
  records: CompendiumRecord[];
  rulesSections: RulesSectionRecord[];
  relationships: CompendiumRelationship[];
};

export function preparePlayBundleRecipeStatements(db: GameDb) {
  const getPlayBundleRecipe = prepareRowQuery(db, {
    label: 'play bundle recipe',
    row: playBundleRecipeRowSchema,
    sql: `SELECT recipe_id AS id,
                 seed_kinds_json AS seedKindsJson,
                 include_direct_linked_rules AS includeDirectLinkedRules,
                 relationship_kinds_json AS relationshipKindsJson,
                 allow_followup_hop AS allowFollowupHop,
                 max_records AS maxRecords,
                 max_rules_sections AS maxRulesSections,
                 max_relationships AS maxRelationships
          FROM play_bundle_recipes
          WHERE pack_id = ? AND recipe_id = ?`
  });

  return { getPlayBundleRecipe };
}

/**
 * Builds the bundle a recipe describes: the focus records of its seed kinds, their related
 * records (one hop, or two with `allowFollowupHop`) and the rules sections those records link to,
 * each capped by the recipe's limits.
 */
export function buildPlayBundle(
  deps: PlayBundleDeps,
  input: BuildPlayBundleInput
): PlayBundle | null {
  const recipeRow = deps.getPlayBundleRecipe.get(input.packId, input.recipeId);

  if (!recipeRow) {
    return null;
  }

  const recipe = materializeRecipe(recipeRow);
  const state: PlayBundleState = {
    packId: input.packId,
    recipe,
    seenRecordKeys: new Set<string>(),
    seenRuleSectionIds: new Set<string>(),
    seenRelationshipKeys: new Set<string>(),
    records: [],
    rulesSections: [],
    relationships: []
  };

  collectSeedRecords(deps, state, input.focusRefs);

  const seedRecordKeys = new Set(state.records.map((record) => `${record.kind}:${record.id}`));

  if (recipe.includeDirectLinkedRules) {
    includeLinkedRulesFromRecords(deps, state, state.records);
  }

  const followupSources = collectRelatedRecords(deps, state, [...state.records]);
  if (recipe.allowFollowupHop && followupSources.length > 0) {
    collectRelatedRecords(deps, state, followupSources);
  }

  includeLinkedRulesFromRecords(
    deps,
    state,
    state.records.filter((record) => !seedRecordKeys.has(`${record.kind}:${record.id}`))
  );

  return {
    recipeId: recipe.id,
    focusRefs: input.focusRefs,
    records: state.records,
    rulesSections: state.rulesSections,
    relationships: state.relationships
  };
}

function collectSeedRecords(
  deps: PlayBundleDeps,
  state: PlayBundleState,
  focusRefs: PackScopedRef[]
): void {
  for (const ref of focusRefs) {
    if (state.records.length >= state.recipe.maxRecords) {
      break;
    }

    if (!state.recipe.seedKinds.includes(ref.kind)) {
      continue;
    }

    const row = deps.getCompendiumById.get(state.packId, ref.kind, ref.id);

    if (!row) {
      continue;
    }

    const key = `${row.kind}:${row.id}`;
    if (state.seenRecordKeys.has(key)) {
      continue;
    }

    state.seenRecordKeys.add(key);
    state.records.push(materializeRecord(row));
  }
}

function includeLinkedRulesFromRecords(
  deps: PlayBundleDeps,
  state: PlayBundleState,
  sourceRecords: CompendiumRecord[]
): void {
  for (const record of sourceRecords) {
    for (const ref of record.linkedRules) {
      if (state.rulesSections.length >= state.recipe.maxRulesSections) {
        return;
      }

      if (ref.kind !== 'rules_section' || state.seenRuleSectionIds.has(ref.id)) {
        continue;
      }

      const row = deps.getRuleSectionById.get(state.packId, ref.id);

      if (!row) {
        continue;
      }

      state.seenRuleSectionIds.add(ref.id);
      state.rulesSections.push(materializeRulesSection(row));
    }
  }
}

/** Adds the related records of `sourceRecords` and returns the ones this hop newly added. */
function collectRelatedRecords(
  deps: PlayBundleDeps,
  state: PlayBundleState,
  sourceRecords: CompendiumRecord[]
): CompendiumRecord[] {
  const { recipe } = state;
  const newlyAddedRecords: CompendiumRecord[] = [];

  for (const record of sourceRecords) {
    if (state.relationships.length >= recipe.maxRelationships) {
      break;
    }

    const relatedEntries = deps.getRelatedRecords({
      packId: state.packId,
      ref: { kind: record.kind, id: record.id },
      relationshipKinds: recipe.relationshipKinds,
      limit: recipe.maxRelationships - state.relationships.length
    });

    for (const entry of relatedEntries) {
      if (state.relationships.length >= recipe.maxRelationships) {
        break;
      }

      const relationshipKey = [
        entry.relationship.kind,
        entry.relationship.source.kind,
        entry.relationship.source.id,
        entry.relationship.target.kind,
        entry.relationship.target.id
      ].join(':');

      if (!state.seenRelationshipKeys.has(relationshipKey)) {
        state.seenRelationshipKeys.add(relationshipKey);
        state.relationships.push(entry.relationship);
      }

      const recordKey = `${entry.record.kind}:${entry.record.id}`;
      if (state.records.length < recipe.maxRecords && !state.seenRecordKeys.has(recordKey)) {
        state.seenRecordKeys.add(recordKey);
        state.records.push(entry.record);
        newlyAddedRecords.push(entry.record);
      }
    }
  }

  return newlyAddedRecords;
}
