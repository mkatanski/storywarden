import type { RuntimeSubjectRef, TurnMetadata, Visibility } from '@storywarden/shared/domain';
import type { ResourceMutationResult } from '../../domain/runtime-subject-state.types';
import type { EventLogRepository } from '@storywarden/audit';

// The two runtime-state events the command handlers log: `resource_state_changed` (the resource
// and recovery commands) and `effect_state_changed` (the effect and recovery commands). `source`
// tells which kind of command made the change.

/** Appends `resource_state_changed` for one resource mutation, with the mutation's visibility. */
export function appendResourceStateChangedEvent(input: {
  eventLog: Pick<EventLogRepository, 'append'>;
  metadata: TurnMetadata | undefined;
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
    { visibility: input.result.visibility, turn: input.metadata }
  );
}

/** Appends `effect_state_changed` for one effect state change. */
export function appendEffectStateChangedEvent(input: {
  eventLog: Pick<EventLogRepository, 'append'>;
  metadata: TurnMetadata | undefined;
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
    { visibility: input.visibility, turn: input.metadata }
  );
}
