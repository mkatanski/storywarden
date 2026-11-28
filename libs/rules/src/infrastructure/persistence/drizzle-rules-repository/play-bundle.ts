import { and, eq } from 'drizzle-orm';
import { playBundleRecipes, selectRow, type DrizzleDb } from '@storywarden/core/database';
import type { PackScopedRef } from '@storywarden/shared/domain';
import type { CompendiumLookup } from './compendium-lookup';
import type { RelatedRecords } from './related-records';
import {
  PLAY_BUNDLE_RECIPE_COLUMNS,
  materializeRecipe,
  materializeRecord,
  materializeRulesSection,
  playBundleRecipeRow
} from './rows';
import type { RulesSections } from './rules-sections';
import type {
  BuildPlayBundleInput,
  CompendiumRecord,
  CompendiumRelationship,
  PlayBundle,
  PlayBundleRecipe,
  RulesSectionRecord
} from '../../../domain/rules-lookup.types';

/** The database the recipes are read from, and the collaborators a bundle reads through. */
export type PlayBundleBuilderDeps = {
  db: DrizzleDb;
  lookup: CompendiumLookup;
  sections: RulesSections;
  related: RelatedRecords;
};

/** What one `build` call has collected so far, shared by its collection steps. */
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

/**
 * Builds play bundles from the recipes indexed for a pack. It reads records, rules sections and
 * relationships through the rules repository's other collaborators.
 */
export class PlayBundleBuilder {
  private readonly db: DrizzleDb;
  private readonly lookup: CompendiumLookup;
  private readonly sections: RulesSections;
  private readonly related: RelatedRecords;

  constructor(deps: PlayBundleBuilderDeps) {
    this.db = deps.db;
    this.lookup = deps.lookup;
    this.sections = deps.sections;
    this.related = deps.related;
  }

  /**
   * Builds the bundle a recipe describes: the focus records of its seed kinds, their related
   * records (one hop, or two with `allowFollowupHop`) and the rules sections those records link
   * to, each capped by the recipe's limits.
   */
  build(input: BuildPlayBundleInput): PlayBundle | null {
    const recipeRow = selectRow(
      this.db
        .select(PLAY_BUNDLE_RECIPE_COLUMNS)
        .from(playBundleRecipes)
        .where(
          and(
            eq(playBundleRecipes.packId, input.packId),
            eq(playBundleRecipes.recipeId, input.recipeId)
          )
        ),
      playBundleRecipeRow
    );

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

    this.collectSeedRecords(state, input.focusRefs);

    const seedRecordKeys = new Set(state.records.map((record) => `${record.kind}:${record.id}`));

    if (recipe.includeDirectLinkedRules) {
      this.includeLinkedRulesFromRecords(state, state.records);
    }

    const followupSources = this.collectRelatedRecords(state, [...state.records]);
    if (recipe.allowFollowupHop && followupSources.length > 0) {
      this.collectRelatedRecords(state, followupSources);
    }

    this.includeLinkedRulesFromRecords(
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

  private collectSeedRecords(state: PlayBundleState, focusRefs: PackScopedRef[]): void {
    for (const ref of focusRefs) {
      if (state.records.length >= state.recipe.maxRecords) {
        break;
      }

      if (!state.recipe.seedKinds.includes(ref.kind)) {
        continue;
      }

      const row = this.lookup.getRowById(state.packId, ref.kind, ref.id);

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

  private includeLinkedRulesFromRecords(
    state: PlayBundleState,
    sourceRecords: CompendiumRecord[]
  ): void {
    for (const record of sourceRecords) {
      for (const ref of record.linkedRules) {
        if (state.rulesSections.length >= state.recipe.maxRulesSections) {
          return;
        }

        if (state.seenRuleSectionIds.has(ref.id)) {
          continue;
        }

        const row = this.sections.getRowById(state.packId, ref.id);

        if (!row) {
          continue;
        }

        state.seenRuleSectionIds.add(ref.id);
        state.rulesSections.push(materializeRulesSection(row));
      }
    }
  }

  /** Adds the related records of `sourceRecords` and returns the ones this hop newly added. */
  private collectRelatedRecords(
    state: PlayBundleState,
    sourceRecords: CompendiumRecord[]
  ): CompendiumRecord[] {
    const { recipe } = state;
    const newlyAddedRecords: CompendiumRecord[] = [];

    for (const record of sourceRecords) {
      if (state.relationships.length >= recipe.maxRelationships) {
        break;
      }

      const relatedEntries = this.related.get({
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
}
