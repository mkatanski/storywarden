import type { Visibility } from '#shared/visibility.js';
import type {
  CharacterReconciliationRecorder,
  CharacterStateReconciliation,
  ResourceMutationResult,
  RuntimeSubjectRef
} from '#domains/actors/index.js';
import type { EventLog, EventMetadata } from '#domains/audit/index.js';

export function appendResourceStateChangedEvent(input: {
  eventLog: Pick<EventLog, 'append'>;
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
  eventLog: Pick<EventLog, 'append'>;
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

export type CharacterProjectionRefreshReason =
  'owned_item_granted' | 'owned_item_location_changed' | 'power_prepared' | 'power_unprepared';

/** What `refreshCharacterProjection` uses: the refresh itself, and the reconciliation recorder. */
export type CharacterProjectionRefresh = {
  refreshCharacterProjection: (input: {
    characterId: string;
    reason: CharacterProjectionRefreshReason;
  }) => CharacterStateReconciliation | null;
  reconciliationRecorder: Pick<CharacterReconciliationRecorder, 'record'>;
};

/** Refreshes the character's projection and records the reconciliation, if the refresh made one. */
export function refreshCharacterProjection(
  refresh: CharacterProjectionRefresh,
  characterId: string,
  reason: CharacterProjectionRefreshReason
): void {
  const reconciliation = refresh.refreshCharacterProjection({ characterId, reason });

  if (reconciliation) {
    refresh.reconciliationRecorder.record({ characterId, reconciliation });
  }
}
