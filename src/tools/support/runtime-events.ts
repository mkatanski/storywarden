import type { Visibility } from '#domains/audit/types.js';
import type { CharacterStateReconciliation } from '#domains/actors/state/projection-service.js';
import type { ResourceMutationResult } from '#domains/actors/state/resource-state-service.js';
import type { RuntimeSubjectRef } from '#domains/actors/runtime-subject.js';
import type { CharacterProjectionRefreshReason, EventLogLike, ToolContext } from '../context.js';

type EventMetadata = { turnId?: string; policyVersionId?: number };

const visibilityPrecedence: Record<Visibility, number> = {
  public: 0,
  reveal_later: 1,
  owner_audit: 2,
  gm_hidden: 3
};

export function aggregateRuntimeEventVisibility(visibilities: Visibility[]) {
  let mostRestrictive: Visibility = 'public';

  for (const visibility of visibilities) {
    if (visibilityPrecedence[visibility] > visibilityPrecedence[mostRestrictive]) {
      mostRestrictive = visibility;
    }
  }

  return mostRestrictive;
}

function reconciliationResourceIds(reconciliation: CharacterStateReconciliation) {
  return [
    ...reconciliation.initializedResources,
    ...reconciliation.clampedResources.map((resource) => resource.resourceId),
    ...reconciliation.maxValueChangedResources.map((resource) => resource.resourceId),
    ...reconciliation.visibilityChangedResources.map((resource) => resource.resourceId)
  ];
}

function reconciliationVisibilities(
  reconciliation: CharacterStateReconciliation,
  lookupResourceVisibility: (resourceId: string) => Visibility | null
) {
  return [
    ...reconciliationResourceIds(reconciliation).flatMap((resourceId) => {
      const visibility = lookupResourceVisibility(resourceId);
      return visibility ? [visibility] : [];
    }),
    ...reconciliation.visibilityChangedResources.flatMap((resource) => [
      resource.fromVisibility,
      resource.toVisibility
    ])
  ];
}

export function appendResourceStateChangedEvent(input: {
  eventLog: EventLogLike;
  metadata?: EventMetadata;
  result: ResourceMutationResult;
  sessionId: string;
  source: 'runtime_tool' | 'recovery';
}) {
  input.eventLog.append(
    input.sessionId,
    'resource_state_changed',
    {
      subject: input.result.subject,
      resourceId: input.result.resourceId,
      changeKind: input.result.changeKind,
      before: input.result.before,
      after: input.result.after,
      reasonCode: input.result.reasonCode,
      source: input.source
    },
    input.result.visibility,
    input.metadata
  );
}

export function appendEffectStateChangedEvent(input: {
  eventLog: EventLogLike;
  metadata?: EventMetadata;
  sessionId: string;
  effectStateId: string;
  subject: RuntimeSubjectRef;
  effectId: string;
  changeKind: 'applied' | 'removed' | 'superseded';
  beforeStatus: 'active' | 'expired' | 'removed' | 'superseded' | null;
  afterStatus: 'active' | 'expired' | 'removed' | 'superseded';
  exclusiveSlotKey?: string | null;
  reasonCode: string;
  visibility: Visibility;
  source: 'runtime_tool' | 'recovery';
  supersededEffectStateId?: string;
  replacedByEffectStateId?: string;
}) {
  input.eventLog.append(
    input.sessionId,
    'effect_state_changed',
    {
      effectStateId: input.effectStateId,
      subject: input.subject,
      effectId: input.effectId,
      changeKind: input.changeKind,
      beforeStatus: input.beforeStatus,
      afterStatus: input.afterStatus,
      reasonCode: input.reasonCode,
      source: input.source,
      ...(input.exclusiveSlotKey ? { exclusiveSlotKey: input.exclusiveSlotKey } : {}),
      ...(input.supersededEffectStateId
        ? { supersededEffectStateId: input.supersededEffectStateId }
        : {}),
      ...(input.replacedByEffectStateId
        ? { replacedByEffectStateId: input.replacedByEffectStateId }
        : {})
    },
    input.visibility,
    input.metadata
  );
}

type ReconciledEventContext = Pick<
  ToolContext,
  'eventLog' | 'sessionId' | 'resourceRepo' | 'getEventMetadata'
>;

export function appendCharacterStateReconciledEvent(
  ctx: ReconciledEventContext,
  input: { characterId: string; reconciliation: CharacterStateReconciliation }
): void {
  const visibility = aggregateRuntimeEventVisibility(
    reconciliationVisibilities(input.reconciliation, (resourceId) => {
      const row = ctx.resourceRepo.get({ kind: 'character', id: input.characterId }, resourceId);
      return row?.visibility ?? null;
    })
  );

  ctx.eventLog.append(
    ctx.sessionId,
    'character_state_reconciled',
    {
      characterId: input.characterId,
      ...input.reconciliation
    },
    visibility,
    ctx.getEventMetadata()
  );
}

export function refreshCharacterProjection(
  ctx: ReconciledEventContext & Pick<ToolContext, 'refreshCharacterProjection'>,
  characterId: string,
  reason: CharacterProjectionRefreshReason
): void {
  const reconciliation = ctx.refreshCharacterProjection({ characterId, reason });

  if (reconciliation) {
    appendCharacterStateReconciledEvent(ctx, { characterId, reconciliation });
  }
}
