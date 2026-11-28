import { randomUUID } from 'node:crypto';
import type { CampaignContext, Visibility } from '@storywarden/shared/domain';
import type {
  NarrativePromotion,
  RelationshipStateRow
} from '../../domain/relationship-state.types';
import { assertRoleRefKind, refKindAllowed, resolveVisibility } from './kind-constraints';
import type { NarrativeKindCatalogs, RelationshipKindDefinition } from './kind-definitions';
import type { NarrativeRef, NarrativeStateServiceDeps } from './types';

export type RelationshipStatesDeps = Pick<
  NarrativeStateServiceDeps,
  'resolver' | 'relationships'
> & {
  kinds: NarrativeKindCatalogs;
};

export type RelationshipStateInput = {
  kind: string;
  source: NarrativeRef;
  target: NarrativeRef;
  summary: string;
  visibility?: Visibility;
  promotion?: NarrativePromotion;
  strengthValue?: number;
  rankKey?: string;
};

function compareNarrativeRefs(left: NarrativeRef, right: NarrativeRef) {
  return left.kind.localeCompare(right.kind) || left.id.localeCompare(right.id);
}

/**
 * Checks the endpoint ref kinds against the kind definition. Non-directional relationships are
 * stored in one canonical endpoint order, so either direction finds the same row.
 */
function resolveRelationshipEndpoints(
  kind: string,
  definition: RelationshipKindDefinition | null,
  source: NarrativeRef,
  target: NarrativeRef
) {
  if (!definition) {
    return { source, target };
  }

  const directAllowed =
    refKindAllowed(definition.sourceKinds, source) &&
    refKindAllowed(definition.targetKinds, target);

  if (definition.directional) {
    if (!directAllowed) {
      assertRoleRefKind('source', `relationship kind "${kind}"`, definition.sourceKinds, source);
      assertRoleRefKind('target', `relationship kind "${kind}"`, definition.targetKinds, target);
    }

    return { source, target };
  }

  const reverseAllowed =
    refKindAllowed(definition.sourceKinds, target) &&
    refKindAllowed(definition.targetKinds, source);

  if (!directAllowed && !reverseAllowed) {
    throw new Error(
      `Invalid ref kinds "${source.kind}" and "${target.kind}" for relationship kind "${kind}"`
    );
  }

  if (directAllowed && reverseAllowed) {
    return compareNarrativeRefs(source, target) <= 0
      ? { source, target }
      : { source: target, target: source };
  }

  return directAllowed ? { source, target } : { source: target, target: source };
}

function assertRelationshipValueMode(
  kind: string,
  definition: RelationshipKindDefinition | null,
  relationship: {
    strengthValue?: number;
    rankKey?: string;
  }
) {
  if (!definition) {
    return;
  }

  switch (definition.valueMode) {
    case 'none':
      if (relationship.strengthValue !== undefined || relationship.rankKey !== undefined) {
        throw new Error(`Relationship kind "${kind}" does not allow numeric or ranked values`);
      }
      return;
    case 'integer':
      if (relationship.rankKey !== undefined) {
        throw new Error(`Relationship kind "${kind}" does not allow rankKey`);
      }

      if (
        relationship.strengthValue !== undefined &&
        !Number.isInteger(relationship.strengthValue)
      ) {
        throw new Error(`Relationship kind "${kind}" requires an integer strengthValue`);
      }
      return;
    case 'rank':
      if (relationship.strengthValue !== undefined) {
        throw new Error(`Relationship kind "${kind}" does not allow strengthValue`);
      }
      return;
  }
}

/** Upserts each campaign's relationships by kind and endpoints. */
export class RelationshipStates {
  constructor(private readonly deps: RelationshipStatesDeps) {}

  /**
   * Adds the relationship, or updates the summary and values of the existing one. An existing
   * relationship keeps its id, visibility, promotion and status.
   */
  upsert(campaign: CampaignContext, relationship: RelationshipStateInput): RelationshipStateRow {
    const source = this.deps.resolver.assertResolvable(campaign, relationship.source);
    const target = this.deps.resolver.assertResolvable(campaign, relationship.target);
    const definition = this.deps.kinds
      .get(campaign.system)
      .relationshipDefinition(relationship.kind);

    const normalized = resolveRelationshipEndpoints(relationship.kind, definition, source, target);
    assertRelationshipValueMode(relationship.kind, definition, relationship);

    const existing = this.findByNaturalKey(campaign, {
      kind: relationship.kind,
      source: normalized.source,
      target: normalized.target
    });
    const nextPromotion = existing?.promotion ?? relationship.promotion ?? 'none';
    const nextStatus = existing?.status ?? 'active';

    return this.deps.relationships.upsert({
      id: existing?.id ?? randomUUID(),
      campaignId: campaign.campaignId,
      kind: relationship.kind,
      sourceRefKind: normalized.source.kind,
      sourceRefId: normalized.source.id,
      targetRefKind: normalized.target.kind,
      targetRefId: normalized.target.id,
      summary: relationship.summary,
      visibility: existing?.visibility ?? resolveVisibility(relationship.visibility, definition),
      promotion: nextPromotion,
      status: nextStatus,
      strengthValue: relationship.strengthValue ?? null,
      rankKey: relationship.rankKey ?? null
    });
  }

  private findByNaturalKey(
    campaign: CampaignContext,
    inputRef: {
      kind: string;
      source: NarrativeRef;
      target: NarrativeRef;
    }
  ): RelationshipStateRow | undefined {
    return this.deps.relationships.listByCampaign(campaign.campaignId).find((row) => {
      return (
        row.kind === inputRef.kind &&
        row.sourceRefKind === inputRef.source.kind &&
        row.sourceRefId === inputRef.source.id &&
        row.targetRefKind === inputRef.target.kind &&
        row.targetRefId === inputRef.target.id
      );
    });
  }
}
