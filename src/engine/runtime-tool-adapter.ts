import type { Visibility } from '../audit/types.js';
import type { CharacterStateReconciliation } from '../character-state/projection-service.js';
import type { RuntimeSubjectEffectStateRow } from '../db/repositories/runtime-subject-effect-repository.js';
import type { RuntimeSubjectResourceStateRow } from '../db/repositories/runtime-subject-resource-repository.js';
import type { EntityInstantiationService } from '../entity-instantiation/service.js';
import type { InstantiatedEncounterEntity } from '../entity-instantiation/types.js';
import type { OwnedRuntimeCollectionsService } from '../owned-runtime-collections/service.js';
import type {
  OwnedItemInstance,
  PowerStateView,
  PreparedPowerState
} from '../owned-runtime-collections/types.js';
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
  GrantOwnedItemToolInput,
  GetRuntimeStateToolInput,
  GetCharacterRuntimeStateToolInput,
  InstantiateEncounterEntityToolInput,
  ListOwnedItemsToolInput,
  ListPowerStateToolInput,
  PreparePowerToolInput,
  RemoveEncounterEntityToolInput,
  RemoveEffectToolInput,
  RestoreResourceToolInput,
  RestoreSubjectResourceToolInput,
  SetOwnedItemLocationToolInput,
  SetResourceValueToolInput,
  SetSubjectResourceValueToolInput,
  SpendResourceToolInput,
  SpendSubjectResourceToolInput,
  UnpreparePowerToolInput
} from './tool-registry.js';
import { promiseTry } from '../core/promise-try.js';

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
  get(subject: RuntimeSubjectRef, resourceId: string): RuntimeSubjectResourceStateRow | null;
};

type EffectRepoLike = {
  get(id: string): RuntimeSubjectEffectStateRow | null;
};

type RuntimeToolAdapterTransactionRunner = <T>(work: () => T) => T;

type CharacterProjectionRefreshReason =
  'owned_item_granted' | 'owned_item_location_changed' | 'power_prepared' | 'power_unprepared';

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
  ownedRuntimeCollections?: Pick<
    OwnedRuntimeCollectionsService,
    | 'getOwnedItem'
    | 'grantItem'
    | 'setItemLocation'
    | 'listOwnedItems'
    | 'preparePower'
    | 'unpreparePower'
    | 'listPowerState'
  >;
  entityInstantiation?: Pick<EntityInstantiationService, 'instantiate' | 'remove'>;
  recoveryService: Pick<RecoveryStateService, 'applyRecovery'>;
  sessionId: string;
  systemModuleId: string;
  systemModuleVersion: string;
  characters: CharacterRepoLike;
  refreshCharacterProjection?: (input: {
    characterId: string;
    reason: CharacterProjectionRefreshReason;
  }) => CharacterStateReconciliation | null;
  getEventMetadata?: () => { turnId: string; policyVersionId: number } | undefined;
  transaction: RuntimeToolAdapterTransactionRunner;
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
    spendSubjectResource?(input: SpendSubjectResourceToolInput): Promise<ResourceMutationResult>;
    spendResource(input: SpendResourceToolInput): Promise<ResourceMutationResult>;
    restoreSubjectResource?(
      input: RestoreSubjectResourceToolInput
    ): Promise<ResourceMutationResult>;
    restoreResource(input: RestoreResourceToolInput): Promise<ResourceMutationResult>;
    setSubjectResourceValue?(
      input: SetSubjectResourceValueToolInput
    ): Promise<ResourceMutationResult>;
    setResourceValue(input: SetResourceValueToolInput): Promise<ResourceMutationResult>;
    applySubjectEffect?(input: ApplySubjectEffectToolInput): Promise<ApplyEffectResult>;
    applyEffect(input: ApplyEffectToolInput): Promise<ApplyEffectResult>;
    removeEffect(input: RemoveEffectToolInput): Promise<RemoveEffectResult>;
    evaluateSubjectEffectExpiry?(
      input: EvaluateSubjectEffectExpiryToolInput
    ): Promise<ReturnType<EffectStateService['evaluateEffectExpiry']>>;
    evaluateEffectExpiry(
      input: EvaluateEffectExpiryToolInput
    ): Promise<ReturnType<EffectStateService['evaluateEffectExpiry']>>;
    expireEffects(
      input: ExpireEffectsToolInput
    ): Promise<ReturnType<EffectStateService['expireEffects']>>;
    applySubjectRecovery?(input: ApplySubjectRecoveryToolInput): Promise<RecoveryApplicationResult>;
    applyRecovery(input: ApplyRecoveryToolInput): Promise<RecoveryApplicationResult>;
    listOwnedItems?(input: ListOwnedItemsToolInput): Promise<{ items: OwnedItemInstance[] }>;
    grantOwnedItem?(input: GrantOwnedItemToolInput): Promise<OwnedItemInstance>;
    setOwnedItemLocation?(input: SetOwnedItemLocationToolInput): Promise<OwnedItemInstance>;
    listPowerState?(input: ListPowerStateToolInput): Promise<PowerStateView>;
    preparePower?(input: PreparePowerToolInput): Promise<PreparedPowerState>;
    unpreparePower?(input: UnpreparePowerToolInput): Promise<{ ok: true }>;
    instantiateEncounterEntity?(
      input: InstantiateEncounterEntityToolInput
    ): Promise<InstantiatedEncounterEntity>;
    removeEncounterEntity?(
      input: RemoveEncounterEntityToolInput
    ): Promise<{ entityId: string; removedCombatantIds: string[] }>;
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

function maybeCharacterIdFromSubject(subject: RuntimeSubjectRef) {
  return subject.kind === 'character' ? subject.id : undefined;
}

function runtimeSubjectAuditFields(subject: RuntimeSubjectRef) {
  return subject.kind === 'character' ? { characterId: subject.id } : { subject };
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
      ...runtimeSubjectAuditFields(input.result.subject),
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
      ...runtimeSubjectAuditFields(input.subject),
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

  const assertScopedSubject = (subject: RuntimeSubjectRef) => {
    if (subject.kind === 'character') {
      assertScopedCharacter(subject.id);
    }

    return subject;
  };

  const getScopedEffectState = (effectStateId: string) => {
    const effect = input.effectRepo.get(effectStateId);

    if (!effect) {
      throw new Error(`Effect state not found: ${effectStateId}`);
    }

    assertScopedSubject(effect.subject);
    return effect;
  };

  const assertScopedCollectionOwner = (owner: RuntimeSubjectRef) => {
    if (owner.kind !== 'character') {
      throw new Error(`Phase 1 owned runtime collections only support character owners`);
    }

    assertScopedCharacter(owner.id);

    return owner;
  };

  const appendCharacterStateReconciled = (inputValue: {
    characterId: string;
    reconciliation: CharacterStateReconciliation;
  }) => {
    const visibility = aggregateRuntimeEventVisibility(
      reconciliationVisibilities(inputValue.reconciliation, (resourceId) => {
        const row = input.resourceRepo.get(
          {
            kind: 'character',
            id: inputValue.characterId
          },
          resourceId
        );
        return row?.visibility ?? null;
      })
    );

    input.eventLog.append(
      input.sessionId,
      'character_state_reconciled',
      {
        characterId: inputValue.characterId,
        ...inputValue.reconciliation
      },
      visibility,
      input.getEventMetadata?.()
    );
  };

  const refreshCharacterProjection = (
    characterId: string,
    reason: CharacterProjectionRefreshReason
  ) => {
    const reconciliation = input.refreshCharacterProjection?.({
      characterId,
      reason
    });

    if (reconciliation) {
      appendCharacterStateReconciled({
        characterId,
        reconciliation
      });
    }
  };

  const ownedRuntimeCollections = input.ownedRuntimeCollections;
  const collectionHandlers = ownedRuntimeCollections
    ? {
        listOwnedItems({ owner }: ListOwnedItemsToolInput) {
          return promiseTry(() => {
            return {
              items: ownedRuntimeCollections.listOwnedItems(assertScopedCollectionOwner(owner))
            };
          });
        },
        grantOwnedItem({ owner, itemRef, quantity }: GrantOwnedItemToolInput) {
          return promiseTry(() => {
            return input.transaction(() => {
              const metadata = input.getEventMetadata?.();
              const item = ownedRuntimeCollections.grantItem({
                owner: assertScopedCollectionOwner(owner),
                itemRef,
                quantity
              });

              input.eventLog.append(
                input.sessionId,
                'owned_item_granted',
                {
                  itemInstanceId: item.id,
                  owner: item.owner,
                  itemRef: item.itemRef,
                  quantity: item.quantity
                },
                'public',
                metadata
              );
              refreshCharacterProjection(item.owner.id, 'owned_item_granted');

              return item;
            });
          });
        },
        setOwnedItemLocation({
          itemInstanceId,
          location,
          assignmentKey
        }: SetOwnedItemLocationToolInput) {
          return promiseTry(() => {
            return input.transaction(() => {
              const metadata = input.getEventMetadata?.();
              const existing = ownedRuntimeCollections.getOwnedItem(itemInstanceId);

              if (!existing) {
                throw new Error(`Owned item not found: ${itemInstanceId}`);
              }

              assertScopedCollectionOwner(existing.owner);

              const updated = ownedRuntimeCollections.setItemLocation({
                itemInstanceId,
                location,
                ...(assignmentKey !== undefined ? { assignmentKey } : {})
              });

              input.eventLog.append(
                input.sessionId,
                'owned_item_location_changed',
                {
                  itemInstanceId: updated.id,
                  owner: updated.owner,
                  itemRef: updated.itemRef,
                  fromLocation: existing.location,
                  toLocation: updated.location,
                  ...(existing.assignmentKey ? { fromAssignmentKey: existing.assignmentKey } : {}),
                  ...(updated.assignmentKey ? { toAssignmentKey: updated.assignmentKey } : {})
                },
                'public',
                metadata
              );
              refreshCharacterProjection(updated.owner.id, 'owned_item_location_changed');

              return updated;
            });
          });
        },
        listPowerState({ owner }: ListPowerStateToolInput) {
          return promiseTry(() => {
            return ownedRuntimeCollections.listPowerState(assertScopedCollectionOwner(owner));
          });
        },
        preparePower({ owner, powerRef }: PreparePowerToolInput) {
          return promiseTry(() => {
            return input.transaction(() => {
              const metadata = input.getEventMetadata?.();
              const prepared = ownedRuntimeCollections.preparePower({
                owner: assertScopedCollectionOwner(owner),
                powerRef
              });

              input.eventLog.append(
                input.sessionId,
                'power_prepared',
                {
                  owner: prepared.owner,
                  powerRef: prepared.powerRef
                },
                'public',
                metadata
              );
              refreshCharacterProjection(prepared.owner.id, 'power_prepared');

              return prepared;
            });
          });
        },
        unpreparePower({ owner, powerRef }: UnpreparePowerToolInput) {
          return promiseTry(() => {
            return input.transaction(() => {
              const metadata = input.getEventMetadata?.();
              const scopedOwner = assertScopedCollectionOwner(owner);

              ownedRuntimeCollections.unpreparePower({
                owner: scopedOwner,
                powerRef
              });

              input.eventLog.append(
                input.sessionId,
                'power_unprepared',
                {
                  owner: scopedOwner,
                  powerRef
                },
                'public',
                metadata
              );
              refreshCharacterProjection(scopedOwner.id, 'power_unprepared');

              return { ok: true as const };
            });
          });
        }
      }
    : {};
  const entityInstantiation = input.entityInstantiation;
  const encounterEntityHandlers = entityInstantiation
    ? {
        instantiateEncounterEntity({
          encounterId,
          blueprintRef,
          displayNameOverride,
          sideKey
        }: InstantiateEncounterEntityToolInput) {
          return promiseTry(() => {
            return input.transaction(() => {
              const metadata = input.getEventMetadata?.();
              const result = entityInstantiation.instantiate({
                encounterId,
                blueprintRef,
                ...(displayNameOverride ? { displayNameOverride } : {}),
                ...(sideKey ? { sideKey } : {})
              });

              input.eventLog.append(
                input.sessionId,
                'encounter_entity_instantiated',
                {
                  entityId: result.entity.id,
                  encounterId: result.entity.encounterId,
                  blueprintRef: result.entity.blueprintRef,
                  displayName: result.entity.displayName,
                  summary: result.entity.summary,
                  ...(result.entity.sideKey ? { sideKey: result.entity.sideKey } : {})
                },
                'public',
                metadata
              );

              return result.entity;
            });
          });
        },
        removeEncounterEntity({ entityId, reasonCode }: RemoveEncounterEntityToolInput) {
          return promiseTry(() => {
            return input.transaction(() => {
              const metadata = input.getEventMetadata?.();
              const result = entityInstantiation.remove({
                entityId,
                reasonCode
              });

              input.eventLog.append(
                input.sessionId,
                'encounter_entity_removed',
                {
                  ...result,
                  reasonCode
                },
                'public',
                metadata
              );

              return result;
            });
          });
        }
      }
    : {};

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
        return this.spendSubjectResource!({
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
        return this.restoreSubjectResource!({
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
        return this.setSubjectResourceValue!({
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
        return this.applySubjectEffect!({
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
        return this.evaluateSubjectEffectExpiry!({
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
        return this.applySubjectRecovery!({
          subject: {
            kind: 'character',
            id: characterId
          },
          recoveryId,
          context,
          reasonCode
        });
      },
      ...collectionHandlers,
      ...encounterEntityHandlers
    }
  };
}
