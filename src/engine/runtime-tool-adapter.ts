import type { Visibility } from '../audit/types.js';
import type { CharacterStateReconciliation } from '../character-state/projection-service.js';
import type { RuntimeSubjectRef } from '../runtime-subjects/types.js';
import type {
  ApplyEffectResult,
  EffectStateService,
  RemoveEffectResult
} from '../character-state/effect-state-service.js';
import type {
  RecoveryApplicationResult,
  RecoveryStateService
} from '../character-state/recovery-service.js';
import type {
  ResourceMutationResult,
  ResourceStateService
} from '../character-state/resource-state-service.js';
import type {
  ApplyEffectToolInput,
  ApplyRecoveryToolInput,
  ApplySubjectEffectToolInput,
  ApplySubjectRecoveryToolInput,
  EvaluateEffectExpiryToolInput,
  EvaluateSubjectEffectExpiryToolInput,
  ExpireEffectsToolInput,
  GetRuntimeStateToolInput,
  GetCharacterRuntimeStateToolInput,
  RemoveEffectToolInput,
  RestoreResourceToolInput,
  RestoreSubjectResourceToolInput,
  SetResourceValueToolInput,
  SetSubjectResourceValueToolInput,
  SpendResourceToolInput,
  SpendSubjectResourceToolInput
} from './tool-registry.js';
import { promiseTry } from '../core/promise-try.js';
import type {
  CharacterRepoLike,
  EffectRepoLike,
  EventLogLike,
  ResourceRepoLike,
  ToolTransactionRunner
} from '../tools/context.js';
import {
  aggregateRuntimeEventVisibility,
  appendCharacterStateReconciledEvent,
  appendEffectStateChangedEvent,
  appendResourceStateChangedEvent,
  runtimeSubjectAuditFields
} from '../tools/support/runtime-events.js';
import { assertScopedSubject as assertScopedSubjectIn } from '../tools/support/scope.js';

type RuntimeToolAdapterInput = {
  campaignId: string;
  effectRepo: EffectRepoLike;
  effectStateService: Pick<
    EffectStateService,
    | 'applyEffect'
    | 'evaluateEffectExpiry'
    | 'expireEffects'
    | 'listEffects'
    | 'listCharacterEffects'
    | 'removeEffect'
  >;
  eventLog: EventLogLike;
  resourceRepo: ResourceRepoLike;
  resourceStateService: Pick<
    ResourceStateService,
    | 'listResources'
    | 'listCharacterResources'
    | 'restoreResource'
    | 'setResourceValue'
    | 'spendResource'
  >;
  recoveryService: Pick<RecoveryStateService, 'applyRecovery'>;
  sessionId: string;
  systemModuleId: string;
  systemModuleVersion: string;
  characters: CharacterRepoLike;
  getEventMetadata?: () => { turnId: string; policyVersionId: number } | undefined;
  transaction: ToolTransactionRunner;
};

export type RuntimeToolAdapter = {
  appendCharacterStateReconciledEvent(input: {
    characterId: string;
    reconciliation: CharacterStateReconciliation;
  }): void;
  handlers: {
    getRuntimeState(input: GetRuntimeStateToolInput): Promise<{
      subject: RuntimeSubjectRef;
      resources: Array<{
        subject: RuntimeSubjectRef;
        characterId?: string;
        resourceId: string;
        currentValue: number;
        maxValue: number;
        visibility: Visibility;
      }>;
      effects: Array<{
        id: string;
        subject: RuntimeSubjectRef;
        characterId?: string;
        effectId: string;
        status: 'active' | 'expired' | 'removed' | 'superseded';
        visibility: Visibility;
        exclusiveSlotKey?: string;
        durationJson: string;
        stateJson: string;
      }>;
    }>;
    getCharacterRuntimeState(input: GetCharacterRuntimeStateToolInput): Promise<{
      characterId: string;
      resources: Array<{
        subject: RuntimeSubjectRef;
        characterId: string;
        resourceId: string;
        currentValue: number;
        maxValue: number;
        visibility: Visibility;
      }>;
      effects: Array<{
        id: string;
        subject: RuntimeSubjectRef;
        characterId: string;
        effectId: string;
        status: 'active' | 'expired' | 'removed' | 'superseded';
        visibility: Visibility;
        exclusiveSlotKey?: string;
        durationJson: string;
        stateJson: string;
      }>;
    }>;
    spendSubjectResource(input: SpendSubjectResourceToolInput): Promise<ResourceMutationResult>;
    spendResource(input: SpendResourceToolInput): Promise<ResourceMutationResult>;
    restoreSubjectResource(input: RestoreSubjectResourceToolInput): Promise<ResourceMutationResult>;
    restoreResource(input: RestoreResourceToolInput): Promise<ResourceMutationResult>;
    setSubjectResourceValue(
      input: SetSubjectResourceValueToolInput
    ): Promise<ResourceMutationResult>;
    setResourceValue(input: SetResourceValueToolInput): Promise<ResourceMutationResult>;
    applySubjectEffect(input: ApplySubjectEffectToolInput): Promise<ApplyEffectResult>;
    applyEffect(input: ApplyEffectToolInput): Promise<ApplyEffectResult>;
    removeEffect(input: RemoveEffectToolInput): Promise<RemoveEffectResult>;
    evaluateSubjectEffectExpiry(
      input: EvaluateSubjectEffectExpiryToolInput
    ): Promise<ReturnType<EffectStateService['evaluateEffectExpiry']>>;
    evaluateEffectExpiry(
      input: EvaluateEffectExpiryToolInput
    ): Promise<ReturnType<EffectStateService['evaluateEffectExpiry']>>;
    expireEffects(
      input: ExpireEffectsToolInput
    ): Promise<ReturnType<EffectStateService['expireEffects']>>;
    applySubjectRecovery(input: ApplySubjectRecoveryToolInput): Promise<RecoveryApplicationResult>;
    applyRecovery(input: ApplyRecoveryToolInput): Promise<RecoveryApplicationResult>;
  };
};

function normalizeRuntimeEffectState<T extends { exclusiveSlotKey: string | null }>(effect: T) {
  const { exclusiveSlotKey, ...rest } = effect;

  return {
    ...rest,
    ...(exclusiveSlotKey ? { exclusiveSlotKey } : {})
  };
}

function maybeCharacterIdFromSubject(subject: RuntimeSubjectRef) {
  return subject.kind === 'character' ? subject.id : undefined;
}

export function createRuntimeToolAdapter(input: RuntimeToolAdapterInput): RuntimeToolAdapter {
  const eventContext = {
    eventLog: input.eventLog,
    sessionId: input.sessionId,
    resourceRepo: input.resourceRepo,
    getEventMetadata: () => input.getEventMetadata?.()
  };

  const assertScopedSubject = (subject: RuntimeSubjectRef) => assertScopedSubjectIn(input, subject);

  const getScopedEffectState = (effectStateId: string) => {
    const effect = input.effectRepo.get(effectStateId);

    if (!effect) {
      throw new Error(`Effect state not found: ${effectStateId}`);
    }

    assertScopedSubject(effect.subject);
    return effect;
  };

  const appendCharacterStateReconciled = (inputValue: {
    characterId: string;
    reconciliation: CharacterStateReconciliation;
  }) => {
    appendCharacterStateReconciledEvent(eventContext, inputValue);
  };

  return {
    appendCharacterStateReconciledEvent({ characterId, reconciliation }) {
      appendCharacterStateReconciled({
        characterId,
        reconciliation
      });
    },
    handlers: {
      getRuntimeState({ subject }) {
        return promiseTry(() => {
          const scopedSubject = assertScopedSubject(subject);

          return {
            subject: scopedSubject,
            resources: input.resourceStateService.listResources(scopedSubject).map((resource) => ({
              subject: resource.subject,
              ...(maybeCharacterIdFromSubject(resource.subject)
                ? { characterId: resource.subject.id }
                : {}),
              resourceId: resource.resourceId,
              currentValue: resource.currentValue,
              maxValue: resource.maxValue,
              visibility: resource.visibility
            })),
            effects: input.effectStateService.listEffects(scopedSubject).map((effect) =>
              normalizeRuntimeEffectState({
                id: effect.id,
                subject: effect.subject,
                ...(maybeCharacterIdFromSubject(effect.subject)
                  ? { characterId: effect.subject.id }
                  : {}),
                effectId: effect.effectId,
                status: effect.status,
                visibility: effect.visibility,
                exclusiveSlotKey: effect.exclusiveSlotKey,
                durationJson: effect.durationJson,
                stateJson: effect.stateJson
              })
            )
          };
        });
      },
      async getCharacterRuntimeState({ characterId }) {
        const runtimeState = await this.getRuntimeState({
          subject: {
            kind: 'character',
            id: characterId
          }
        });

        return {
          characterId,
          resources: runtimeState.resources.map((resource) => ({
            ...resource,
            characterId
          })),
          effects: runtimeState.effects.map((effect) => ({
            ...effect,
            characterId
          }))
        };
      },
      spendSubjectResource({ subject, resourceId, amount, reasonCode }) {
        return promiseTry(() => {
          return input.transaction(() => {
            const metadata = input.getEventMetadata?.();
            assertScopedSubject(subject);
            const result = input.resourceStateService.spendResource({
              subject,
              resourceId,
              amount,
              reasonCode
            });
            appendResourceStateChangedEvent({
              eventLog: input.eventLog,
              metadata,
              result,
              sessionId: input.sessionId,
              source: 'runtime_tool'
            });
            return result;
          });
        });
      },
      async spendResource({ characterId, resourceId, amount, reasonCode }) {
        return this.spendSubjectResource({
          subject: {
            kind: 'character',
            id: characterId
          },
          resourceId,
          amount,
          reasonCode
        });
      },
      restoreSubjectResource({ subject, resourceId, amount, reasonCode }) {
        return promiseTry(() => {
          return input.transaction(() => {
            const metadata = input.getEventMetadata?.();
            assertScopedSubject(subject);
            const result = input.resourceStateService.restoreResource({
              subject,
              resourceId,
              amount,
              reasonCode
            });
            appendResourceStateChangedEvent({
              eventLog: input.eventLog,
              metadata,
              result,
              sessionId: input.sessionId,
              source: 'runtime_tool'
            });
            return result;
          });
        });
      },
      async restoreResource({ characterId, resourceId, amount, reasonCode }) {
        return this.restoreSubjectResource({
          subject: {
            kind: 'character',
            id: characterId
          },
          resourceId,
          amount,
          reasonCode
        });
      },
      setSubjectResourceValue({ subject, resourceId, value, reasonCode }) {
        return promiseTry(() => {
          return input.transaction(() => {
            const metadata = input.getEventMetadata?.();
            assertScopedSubject(subject);
            const result = input.resourceStateService.setResourceValue({
              subject,
              resourceId,
              value,
              reasonCode
            });
            appendResourceStateChangedEvent({
              eventLog: input.eventLog,
              metadata,
              result,
              sessionId: input.sessionId,
              source: 'runtime_tool'
            });
            return result;
          });
        });
      },
      async setResourceValue({ characterId, resourceId, value, reasonCode }) {
        return this.setSubjectResourceValue({
          subject: {
            kind: 'character',
            id: characterId
          },
          resourceId,
          value,
          reasonCode
        });
      },
      applySubjectEffect({ subject, effectId, reasonCode, state }) {
        return promiseTry(() => {
          return input.transaction(() => {
            const metadata = input.getEventMetadata?.();
            assertScopedSubject(subject);
            const result = input.effectStateService.applyEffect({
              subject,
              effectId,
              reasonCode,
              ...(state ? { state } : {})
            });
            const appliedEffect = getScopedEffectState(result.effectStateId);
            const supersededEffect = result.supersededEffectStateId
              ? getScopedEffectState(result.supersededEffectStateId)
              : null;
            const supersessionVisibility = supersededEffect
              ? aggregateRuntimeEventVisibility([supersededEffect.visibility, result.visibility])
              : result.visibility;

            if (supersededEffect) {
              appendEffectStateChangedEvent({
                eventLog: input.eventLog,
                metadata,
                sessionId: input.sessionId,
                effectStateId: supersededEffect.id,
                subject: supersededEffect.subject,
                effectId: supersededEffect.effectId,
                changeKind: 'superseded',
                beforeStatus: 'active',
                afterStatus: 'superseded',
                exclusiveSlotKey: supersededEffect.exclusiveSlotKey,
                reasonCode: result.reasonCode,
                visibility: supersessionVisibility,
                source: 'runtime_tool',
                replacedByEffectStateId: result.effectStateId
              });
            }

            appendEffectStateChangedEvent({
              eventLog: input.eventLog,
              metadata,
              sessionId: input.sessionId,
              effectStateId: result.effectStateId,
              subject: result.subject,
              effectId: result.effectId,
              changeKind: 'applied',
              beforeStatus: null,
              afterStatus: result.status,
              exclusiveSlotKey: appliedEffect.exclusiveSlotKey,
              reasonCode: result.reasonCode,
              visibility: supersessionVisibility,
              source: 'runtime_tool',
              ...(result.supersededEffectStateId
                ? { supersededEffectStateId: result.supersededEffectStateId }
                : {})
            });

            return result;
          });
        });
      },
      async applyEffect({ characterId, effectId, reasonCode, state }) {
        return this.applySubjectEffect({
          subject: {
            kind: 'character',
            id: characterId
          },
          effectId,
          reasonCode,
          ...(state ? { state } : {})
        });
      },
      removeEffect({ effectStateId, reasonCode }) {
        return promiseTry(() => {
          return input.transaction(() => {
            const metadata = input.getEventMetadata?.();
            const existingEffect = getScopedEffectState(effectStateId);
            const result = input.effectStateService.removeEffect({
              effectStateId,
              reasonCode
            });

            appendEffectStateChangedEvent({
              eventLog: input.eventLog,
              metadata,
              sessionId: input.sessionId,
              effectStateId: result.effectStateId,
              subject: result.subject,
              effectId: result.effectId,
              changeKind: 'removed',
              beforeStatus: existingEffect.status,
              afterStatus: 'removed',
              exclusiveSlotKey: existingEffect.exclusiveSlotKey,
              reasonCode: result.reasonCode,
              visibility: result.visibility,
              source: 'runtime_tool'
            });

            return result;
          });
        });
      },
      evaluateSubjectEffectExpiry({ subject, context }) {
        return promiseTry(() => {
          assertScopedSubject(subject);

          return input.effectStateService.evaluateEffectExpiry({
            subject,
            context
          });
        });
      },
      async evaluateEffectExpiry({ characterId, context }) {
        return this.evaluateSubjectEffectExpiry({
          subject: {
            kind: 'character',
            id: characterId
          },
          context
        });
      },
      expireEffects({ effectStateIds, durationUpdates, reasonCode }) {
        return promiseTry(() => {
          return input.transaction(() => {
            const metadata = input.getEventMetadata?.();
            const existingEffects = effectStateIds.map((currentEffectStateId) =>
              getScopedEffectState(currentEffectStateId)
            );
            const existingEffectsById = new Map(
              existingEffects.map((effect) => [effect.id, effect] as const)
            );
            const scopedDurationUpdates = durationUpdates.map((durationUpdate) => ({
              ...durationUpdate,
              effectStateId: getScopedEffectState(durationUpdate.effectStateId).id
            }));
            const visibilityEffects = Array.from(
              new Map(
                [
                  ...existingEffects,
                  ...scopedDurationUpdates.map((update) =>
                    getScopedEffectState(update.effectStateId)
                  )
                ].map((effect) => [effect.id, effect] as const)
              ).values()
            );
            const result = input.effectStateService.expireEffects({
              effectStateIds,
              durationUpdates: scopedDurationUpdates,
              reasonCode
            });
            const expiredEffects = result.expiredEffectIds.map((effectStateId) => {
              const effect = existingEffectsById.get(effectStateId);

              if (!effect) {
                throw new Error(`Effect state not found: ${effectStateId}`);
              }

              return effect;
            });

            input.eventLog.append(
              input.sessionId,
              'effects_expired',
              {
                expiredEffectIds: result.expiredEffectIds,
                durationUpdates: result.durationUpdates,
                reasonCode: result.reasonCode,
                effects: expiredEffects.map((effect) => ({
                  effectStateId: effect.id,
                  ...runtimeSubjectAuditFields(effect.subject),
                  effectId: effect.effectId,
                  beforeStatus: effect.status,
                  afterStatus: 'expired',
                  ...(effect.exclusiveSlotKey ? { exclusiveSlotKey: effect.exclusiveSlotKey } : {})
                }))
              },
              aggregateRuntimeEventVisibility(visibilityEffects.map((effect) => effect.visibility)),
              metadata
            );

            return result;
          });
        });
      },
      applySubjectRecovery({ subject, recoveryId, context, reasonCode }) {
        return promiseTry(() => {
          return input.transaction(() => {
            const metadata = input.getEventMetadata?.();
            assertScopedSubject(subject);
            const result = input.recoveryService.applyRecovery({
              subject,
              recoveryId,
              context,
              reasonCode
            });

            for (const resourceChange of result.resourceChanges) {
              appendResourceStateChangedEvent({
                eventLog: input.eventLog,
                metadata,
                result: resourceChange,
                sessionId: input.sessionId,
                source: 'recovery'
              });
            }

            for (const effectChange of result.effectChanges) {
              const effect = input.effectRepo.get(effectChange.effectStateId);
              appendEffectStateChangedEvent({
                eventLog: input.eventLog,
                metadata,
                sessionId: input.sessionId,
                effectStateId: effectChange.effectStateId,
                subject: effectChange.subject,
                effectId: effectChange.effectId,
                changeKind: 'removed',
                beforeStatus: 'active',
                afterStatus: 'removed',
                exclusiveSlotKey: effect?.exclusiveSlotKey ?? null,
                reasonCode: effectChange.reasonCode,
                visibility: effectChange.visibility,
                source: 'recovery'
              });
            }

            input.eventLog.append(
              input.sessionId,
              'recovery_applied',
              {
                ...result,
                context
              },
              aggregateRuntimeEventVisibility([
                ...result.resourceChanges.map((change) => change.visibility),
                ...result.effectChanges.map((change) => change.visibility)
              ]),
              metadata
            );

            return result;
          });
        });
      },
      async applyRecovery({ characterId, recoveryId, context, reasonCode }) {
        return this.applySubjectRecovery({
          subject: {
            kind: 'character',
            id: characterId
          },
          recoveryId,
          context,
          reasonCode
        });
      }
    }
  };
}
