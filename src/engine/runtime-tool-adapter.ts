import type { Visibility } from '../audit/types.js';
import type { CharacterEffectStateRow } from '../db/repositories/character-effect-repository.js';
import type { CharacterResourceStateRow } from '../db/repositories/character-resource-repository.js';
import type { CharacterStateReconciliation } from '../character-state/projection-service.js';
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
  EvaluateEffectExpiryToolInput,
  ExpireEffectsToolInput,
  GetCharacterRuntimeStateToolInput,
  RemoveEffectToolInput,
  RestoreResourceToolInput,
  SetResourceValueToolInput,
  SpendResourceToolInput
} from './tool-registry.js';

type EventLogLike = {
  append(
    sessionId: string,
    kind: string,
    payload: unknown,
    visibility?: Visibility,
    metadata?: { turnId?: string; policyVersionId?: number }
  ): number;
};

type CharacterRecord = {
  id: string;
  campaignId: string;
  systemModuleId: string;
  systemModuleVersion: string;
};

type CharacterRepoLike = {
  get(id: string): CharacterRecord | null;
};

type ResourceRepoLike = {
  get(characterId: string, resourceId: string): CharacterResourceStateRow | null;
};

type EffectRepoLike = {
  get(id: string): CharacterEffectStateRow | null;
};

type RuntimeToolAdapterTransactionRunner = <T>(work: () => T) => T;

type RuntimeToolAdapterInput = {
  campaignId: string;
  effectRepo: EffectRepoLike;
  effectStateService: Pick<
    EffectStateService,
    'applyEffect' | 'evaluateEffectExpiry' | 'expireEffects' | 'listCharacterEffects' | 'removeEffect'
  >;
  eventLog: EventLogLike;
  resourceRepo: ResourceRepoLike;
  resourceStateService: Pick<
    ResourceStateService,
    'listCharacterResources' | 'restoreResource' | 'setResourceValue' | 'spendResource'
  >;
  recoveryService: Pick<RecoveryStateService, 'applyRecovery'>;
  sessionId: string;
  systemModuleId: string;
  systemModuleVersion: string;
  characters: CharacterRepoLike;
  getEventMetadata?: () => { turnId: string; policyVersionId: number } | undefined;
  transaction: RuntimeToolAdapterTransactionRunner;
};

export type RuntimeToolAdapter = {
  appendCharacterStateReconciledEvent(input: {
    characterId: string;
    reconciliation: CharacterStateReconciliation;
  }): void;
  handlers: {
    getCharacterRuntimeState(input: GetCharacterRuntimeStateToolInput): Promise<{
      characterId: string;
      resources: Array<{
        characterId: string;
        resourceId: string;
        currentValue: number;
        maxValue: number;
        visibility: Visibility;
      }>;
      effects: Array<{
        id: string;
        characterId: string;
        effectId: string;
        status: 'active' | 'expired' | 'removed' | 'superseded';
        visibility: Visibility;
        exclusiveSlotKey?: string;
        durationJson: string;
        stateJson: string;
      }>;
    }>;
    spendResource(input: SpendResourceToolInput): Promise<ResourceMutationResult>;
    restoreResource(input: RestoreResourceToolInput): Promise<ResourceMutationResult>;
    setResourceValue(input: SetResourceValueToolInput): Promise<ResourceMutationResult>;
    applyEffect(input: ApplyEffectToolInput): Promise<ApplyEffectResult>;
    removeEffect(input: RemoveEffectToolInput): Promise<RemoveEffectResult>;
    evaluateEffectExpiry(input: EvaluateEffectExpiryToolInput): Promise<ReturnType<EffectStateService['evaluateEffectExpiry']>>;
    expireEffects(input: ExpireEffectsToolInput): Promise<ReturnType<EffectStateService['expireEffects']>>;
    applyRecovery(input: ApplyRecoveryToolInput): Promise<RecoveryApplicationResult>;
  };
};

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

function normalizeRuntimeEffectState<T extends { exclusiveSlotKey: string | null }>(effect: T) {
  const { exclusiveSlotKey, ...rest } = effect;

  return {
    ...rest,
    ...(exclusiveSlotKey ? { exclusiveSlotKey } : {})
  };
}

function appendResourceStateChangedEvent(input: {
  eventLog: EventLogLike;
  metadata?: { turnId?: string; policyVersionId?: number };
  result: ResourceMutationResult;
  sessionId: string;
  source: 'runtime_tool' | 'recovery';
}) {
  input.eventLog.append(
    input.sessionId,
    'resource_state_changed',
    {
      characterId: input.result.characterId,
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

function appendEffectStateChangedEvent(input: {
  eventLog: EventLogLike;
  metadata?: { turnId?: string; policyVersionId?: number };
  sessionId: string;
  effectStateId: string;
  characterId: string;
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
      characterId: input.characterId,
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

export function createRuntimeToolAdapter(input: RuntimeToolAdapterInput): RuntimeToolAdapter {
  const assertScopedCharacter = (characterId: string) => {
    const character = input.characters.get(characterId);

    if (
      !character ||
      character.campaignId !== input.campaignId ||
      character.systemModuleId !== input.systemModuleId ||
      character.systemModuleVersion !== input.systemModuleVersion
    ) {
      throw new Error(`Character not found: ${characterId}`);
    }

    return character;
  };

  const getScopedEffectState = (effectStateId: string) => {
    const effect = input.effectRepo.get(effectStateId);

    if (!effect) {
      throw new Error(`Effect state not found: ${effectStateId}`);
    }

    assertScopedCharacter(effect.characterId);
    return effect;
  };

  return {
    appendCharacterStateReconciledEvent({ characterId, reconciliation }) {
      const visibility = aggregateRuntimeEventVisibility(
        reconciliationVisibilities(reconciliation, (resourceId) => {
          const row = input.resourceRepo.get(characterId, resourceId);
          return row?.visibility ?? null;
        })
      );

      input.eventLog.append(
        input.sessionId,
        'character_state_reconciled',
        {
          characterId,
          ...reconciliation
        },
        visibility,
        input.getEventMetadata?.()
      );
    },
    handlers: {
      async getCharacterRuntimeState({ characterId }) {
        assertScopedCharacter(characterId);

        return {
          characterId,
          resources: input.resourceStateService.listCharacterResources(characterId).map((resource) => ({
            characterId: resource.characterId,
            resourceId: resource.resourceId,
            currentValue: resource.currentValue,
            maxValue: resource.maxValue,
            visibility: resource.visibility
          })),
          effects: input.effectStateService
            .listCharacterEffects(characterId)
            .map((effect) =>
              normalizeRuntimeEffectState({
                id: effect.id,
                characterId: effect.characterId,
                effectId: effect.effectId,
                status: effect.status,
                visibility: effect.visibility,
                exclusiveSlotKey: effect.exclusiveSlotKey,
                durationJson: effect.durationJson,
                stateJson: effect.stateJson
              })
            )
        };
      },
      async spendResource({ characterId, resourceId, amount, reasonCode }) {
        return input.transaction(() => {
          const metadata = input.getEventMetadata?.();
          assertScopedCharacter(characterId);
          const result = input.resourceStateService.spendResource({
            characterId,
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
      },
      async restoreResource({ characterId, resourceId, amount, reasonCode }) {
        return input.transaction(() => {
          const metadata = input.getEventMetadata?.();
          assertScopedCharacter(characterId);
          const result = input.resourceStateService.restoreResource({
            characterId,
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
      },
      async setResourceValue({ characterId, resourceId, value, reasonCode }) {
        return input.transaction(() => {
          const metadata = input.getEventMetadata?.();
          assertScopedCharacter(characterId);
          const result = input.resourceStateService.setResourceValue({
            characterId,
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
      },
      async applyEffect({ characterId, effectId, reasonCode, state }) {
        return input.transaction(() => {
          const metadata = input.getEventMetadata?.();
          assertScopedCharacter(characterId);
          const result = input.effectStateService.applyEffect({
            characterId,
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
              characterId: supersededEffect.characterId,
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
            characterId: result.characterId,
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
      },
      async removeEffect({ effectStateId, reasonCode }) {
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
            characterId: result.characterId,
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
      },
      async evaluateEffectExpiry({ characterId, context }) {
        assertScopedCharacter(characterId);

        return input.effectStateService.evaluateEffectExpiry({
          characterId,
          context
        });
      },
      async expireEffects({ effectStateIds, durationUpdates, reasonCode }) {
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
              [...existingEffects, ...scopedDurationUpdates.map((update) =>
                getScopedEffectState(update.effectStateId)
              )].map((effect) => [effect.id, effect] as const)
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
                characterId: effect.characterId,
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
      },
      async applyRecovery({ characterId, recoveryId, context, reasonCode }) {
        return input.transaction(() => {
          const metadata = input.getEventMetadata?.();
          assertScopedCharacter(characterId);
          const result = input.recoveryService.applyRecovery({
            characterId,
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
              characterId: effectChange.characterId,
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
      }
    }
  };
}
