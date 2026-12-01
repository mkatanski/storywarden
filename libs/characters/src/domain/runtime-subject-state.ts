import { AggregateRoot, type RuntimeSubjectRef } from '@storywarden/shared/domain';
import {
  AppliedEffect,
  type AppliedEffectState,
  type EffectApplicationOutcome
} from './applied-effect';
import type {
  EffectDefinition,
  EffectsDocument,
  RecoveryDefinition,
  RecoveryResourceChange,
  ResourcesDocument
} from './character-state.types';
import { EffectNotFoundError } from './effect-not-found.error';
import { CharacterStateReconciledEvent } from './events/character-state-reconciled.event';
import { EffectAppliedEvent } from './events/effect-applied.event';
import { EffectDurationChangedEvent } from './events/effect-duration-changed.event';
import { EffectEndedEvent, type EffectEnding } from './events/effect-ended.event';
import { RecoveryAppliedEvent } from './events/recovery-applied.event';
import { ResourceReconciledEvent } from './events/resource-reconciled.event';
import { ResourceStateChangedEvent } from './events/resource-state-changed.event';
import { RuntimeSubjectStateDiscardedEvent } from './events/runtime-subject-state-discarded.event';
import { ExclusiveSlotOccupiedError } from './exclusive-slot-occupied.error';
import { InvalidEffectDurationError } from './invalid-effect-duration.error';
import { ResourceStateNotFoundError } from './resource-state-not-found.error';
import { evaluateEffectExpiry } from './runtime-subject-state/effect-expiry-evaluation';
import type {
  CharacterSheetView,
  CharacterStateReconciliation,
  EffectExpiryEvaluation,
  RecoveryApplicationResult,
  RemoveEffectResult,
  ResourceMutationResult
} from './runtime-subject-state.types';
import { assertReconcilable, planReconciliation } from './state-reconciliation';
import { SubjectResource, type SubjectResourceState } from './subject-resource';
import { EffectDuration } from './value-objects/effect-duration';
import type { ExpiryContext } from './value-objects/expiry-context';
import type { ReasonCode } from './value-objects/reason-code';
import { ResourceAmount } from './value-objects/resource-amount';
import { ResourcePool } from './value-objects/resource-pool';
import { RuntimeSubject } from './value-objects/runtime-subject';

/** Every event `RuntimeSubjectState` applies. */
export type RuntimeSubjectStateEvent =
  | ResourceStateChangedEvent
  | ResourceReconciledEvent
  | EffectAppliedEvent
  | EffectEndedEvent
  | EffectDurationChangedEvent
  | RecoveryAppliedEvent
  | CharacterStateReconciledEvent
  | RuntimeSubjectStateDiscardedEvent;

function nowIso(): string {
  return new Date().toISOString();
}

/**
 * The runtime state of one subject, a character or an encounter entity: the resources it holds and
 * the effects applied to it. It spends, restores and sets resources within their pools, applies
 * effects under their exclusive slots, removes and expires them, counts their durations down,
 * applies recoveries, reconciles a character's resources with its sheet and starts a new encounter
 * entity's, and it records each change as an event in the order it happened. The
 * repository writes what those events changed, in that order.
 */
export class RuntimeSubjectState extends AggregateRoot<RuntimeSubjectStateEvent> {
  private readonly subject: RuntimeSubject;
  private readonly resources: Map<string, SubjectResource>;
  /** The active effects as loaded, in application order, then the effects applied since. */
  private effects: AppliedEffect[];

  private constructor(
    subject: RuntimeSubject,
    resources: readonly SubjectResourceState[],
    effects: readonly AppliedEffectState[]
  ) {
    super(subject.key);
    this.subject = subject;
    this.resources = new Map(
      resources.map((resource) => [resource.resourceId, SubjectResource.of(resource)] as const)
    );
    this.effects = effects.map((effect) => AppliedEffect.of(effect));
  }

  /** The subject's stored state: its resources, and its active effects in application order. */
  static restore(
    subject: RuntimeSubjectRef,
    resources: readonly SubjectResourceState[],
    activeEffects: readonly AppliedEffectState[]
  ): RuntimeSubjectState {
    return new RuntimeSubjectState(RuntimeSubject.of(subject), resources, activeEffects);
  }

  get subjectRef(): RuntimeSubjectRef {
    return this.subject.toRef();
  }

  /** The resource's state; `ResourceStateNotFoundError` when the subject holds none of it. */
  resource(resourceId: string): SubjectResource {
    const resource = this.resources.get(resourceId);

    if (!resource) {
      throw new ResourceStateNotFoundError(this.subject.key, resourceId);
    }

    return resource;
  }

  /** Spends `amount` of the resource; refuses to spend more than it holds. */
  spendResource(
    resourceId: string,
    amount: ResourceAmount,
    reasonCode: ReasonCode
  ): ResourceMutationResult {
    const resource = this.resource(resourceId);

    return this.changeResource(
      resource,
      'spent',
      resource.pool.spend(amount, resourceId),
      reasonCode
    );
  }

  /** Restores `amount` of the resource, at most up to its maximum. */
  restoreResource(
    resourceId: string,
    amount: ResourceAmount,
    reasonCode: ReasonCode
  ): ResourceMutationResult {
    const resource = this.resource(resourceId);

    return this.changeResource(resource, 'restored', resource.pool.restore(amount), reasonCode);
  }

  /** Sets the resource to `value`, which must lie between zero and its maximum. */
  setResourceValue(
    resourceId: string,
    value: number,
    reasonCode: ReasonCode
  ): ResourceMutationResult {
    const resource = this.resource(resourceId);

    return this.changeResource(resource, 'set', resource.pool.setTo(value), reasonCode);
  }

  /** The active effects, in application order. */
  activeEffects(): AppliedEffect[] {
    return this.effects.filter((effect) => effect.isActive);
  }

  /** The active effect; `EffectNotFoundError` when no active effect of the subject has the id. */
  activeEffect(effectStateId: string): AppliedEffect {
    const effect = this.effects.find((entry) => entry.id === effectStateId && entry.isActive);

    if (!effect) {
      throw EffectNotFoundError.active(effectStateId);
    }

    return effect;
  }

  /** The effect as it stands now, ended or not, among the effects this state holds. */
  effect(effectStateId: string): AppliedEffect | undefined {
    return this.effects.find((entry) => entry.id === effectStateId);
  }

  /**
   * Applies the effect `definition` defines, under `effectStateId`. When an active effect holds the
   * definition's exclusive slot, the definition decides: it rejects the application, or it
   * supersedes that effect first.
   */
  applyEffect(input: {
    effectStateId: string;
    definition: EffectDefinition;
    reasonCode: ReasonCode;
    state: Record<string, unknown> | undefined;
  }): EffectApplicationOutcome {
    const { effectStateId, definition, reasonCode } = input;
    const superseded = this.occupantOf(definition);

    if (superseded) {
      this.apply(new EffectEndedEvent(this.ending(superseded, 'superseded', nowIso(), reasonCode)));
    }

    this.apply(
      new EffectAppliedEvent({
        subject: this.subject.toRef(),
        effectStateId,
        effectId: definition.id,
        visibility: definition.visibility,
        exclusiveSlotKey: definition.exclusiveSlotKey ?? null,
        duration: EffectDuration.start(definition.duration).toData(),
        state: input.state ?? {},
        appliedAt: nowIso(),
        reasonCode: reasonCode.code,
        supersededEffectStateId: superseded?.id ?? null
      })
    );

    return {
      result: {
        effectStateId,
        effectId: definition.id,
        subject: this.subject.toRef(),
        changeKind: 'applied',
        status: 'active',
        reasonCode: reasonCode.code,
        visibility: definition.visibility,
        ...(superseded ? { supersededEffectStateId: superseded.id } : {})
      },
      applied: this.activeEffect(effectStateId),
      superseded: superseded ? (this.effect(superseded.id) ?? null) : null
    };
  }

  /** Removes the active effect. */
  removeEffect(effectStateId: string, reasonCode: ReasonCode): RemoveEffectResult {
    const effect = this.activeEffect(effectStateId);

    this.apply(new EffectEndedEvent(this.ending(effect, 'removed', nowIso(), reasonCode)));

    return {
      effectStateId: effect.id,
      effectId: effect.effectId,
      subject: this.subject.toRef(),
      changeKind: 'removed',
      reasonCode: reasonCode.code,
      visibility: effect.visibility
    };
  }

  /**
   * Which active effects passing `context` ends, and the durations the others count down to;
   * changes nothing.
   */
  evaluateExpiry(context: ExpiryContext): EffectExpiryEvaluation {
    return evaluateEffectExpiry(this.activeEffects(), context);
  }

  /**
   * Counts the active effect down to `duration`, which must keep what its definition runs on and
   * be shorter than what remains.
   */
  countDownEffect(
    effectStateId: string,
    definition: EffectDefinition,
    duration: EffectDuration,
    reasonCode: ReasonCode
  ): void {
    const effect = this.activeEffect(effectStateId);

    if (!effect.duration().acceptsUpdate(definition.duration, duration)) {
      throw InvalidEffectDurationError.update(effect.id);
    }

    this.apply(
      new EffectDurationChangedEvent(
        this.subject.toRef(),
        effect.id,
        duration.toData(),
        reasonCode.code
      )
    );
  }

  /** Ends the active effect as expired, at `endedAt`. */
  expireEffect(effectStateId: string, endedAt: string, reasonCode: ReasonCode): void {
    const effect = this.activeEffect(effectStateId);

    this.apply(new EffectEndedEvent(this.ending(effect, 'expired', endedAt, reasonCode)));
  }

  /**
   * Applies `recovery`: changes its resources in order, then removes every active effect each of
   * its effect changes names. The caller checks that its context meets its requirements.
   */
  applyRecovery(recovery: RecoveryDefinition, reasonCode: ReasonCode): RecoveryApplicationResult {
    const resourceChanges = recovery.resourceChanges.map((change) =>
      this.applyRecoveryResourceChange(change, reasonCode)
    );
    const effectChanges = recovery.effectChanges.flatMap((change) =>
      this.activeEffects()
        .filter((effect) => effect.effectId === change.effectId)
        .map((effect) => this.removeEffect(effect.id, reasonCode))
    );
    const result: RecoveryApplicationResult = {
      subject: this.subject.toRef(),
      recoveryId: recovery.id,
      reasonCode: reasonCode.code,
      resourceChanges,
      effectChanges
    };

    this.apply(new RecoveryAppliedEvent(result));
    return result;
  }

  /**
   * Brings the character's resources in line with the module's definitions and its sheet, as
   * `planReconciliation` works out, writing every defined resource; it refuses a state that holds
   * resources or active effects the module no longer defines.
   */
  reconcile(
    definitions: { resources: ResourcesDocument; effects: EffectsDocument },
    sheet: CharacterSheetView,
    trigger: CharacterStateReconciliation['trigger']
  ): CharacterStateReconciliation {
    const reconciliation = { trigger, ...this.reconcileResources(definitions, sheet).changes };

    this.apply(new CharacterStateReconciledEvent(this.subject.toRef().id, reconciliation));
    return reconciliation;
  }

  /**
   * Starts the resources of an encounter entity the session just instantiated, by the
   * reconciliation a character's resources go through, against the entity's module state and
   * derived cache: its state holds none yet, so every resource the module defines starts at its
   * initial value, at most its maximum, with the definition's visibility. Returns them, in
   * definition order.
   */
  initializeResources(
    definitions: { resources: ResourcesDocument; effects: EffectsDocument },
    sheet: CharacterSheetView
  ): SubjectResourceState[] {
    return this.reconcileResources(definitions, sheet).pools;
  }

  /** Discards every resource and effect of the subject, which leaves play. */
  discard(): void {
    this.apply(new RuntimeSubjectStateDiscardedEvent(this.subject.toRef()));
  }

  protected onRuntimeSubjectStateDiscardedEvent(): void {
    this.resources.clear();
    this.effects = [];
  }

  protected onResourceStateChangedEvent({ change }: ResourceStateChangedEvent): void {
    const resource = this.resource(change.resourceId);

    this.resources.set(
      resource.id,
      resource.withPool(ResourcePool.of(change.after.currentValue, change.after.maxValue))
    );
  }

  protected onResourceReconciledEvent(event: ResourceReconciledEvent): void {
    this.resources.set(
      event.resourceId,
      SubjectResource.of({
        resourceId: event.resourceId,
        currentValue: event.currentValue,
        maxValue: event.maxValue,
        visibility: event.visibility
      })
    );
  }

  protected onEffectAppliedEvent({ application }: EffectAppliedEvent): void {
    this.effects = [
      ...this.effects,
      AppliedEffect.of({
        id: application.effectStateId,
        effectId: application.effectId,
        status: 'active',
        visibility: application.visibility,
        exclusiveSlotKey: application.exclusiveSlotKey,
        durationJson: JSON.stringify(application.duration)
      })
    ];
  }

  protected onEffectEndedEvent({ ending }: EffectEndedEvent): void {
    this.replaceEffect(ending.effectStateId, (effect) => effect.endedAs(ending.status));
  }

  protected onEffectDurationChangedEvent(event: EffectDurationChangedEvent): void {
    this.replaceEffect(event.effectStateId, (effect) => effect.runningFor(event.duration));
  }

  /**
   * Writes every defined resource as `planReconciliation` works it out, and hands back the plan;
   * refuses a state that holds resources or active effects the module no longer defines.
   */
  private reconcileResources(
    definitions: { resources: ResourcesDocument; effects: EffectsDocument },
    sheet: CharacterSheetView
  ): ReturnType<typeof planReconciliation> {
    assertReconcilable(
      definitions,
      [...this.resources.keys()],
      this.activeEffects().map((effect) => effect.effectId)
    );

    const plan = planReconciliation(definitions.resources, this.resources, sheet);

    for (const pool of plan.pools) {
      this.apply(
        new ResourceReconciledEvent(
          this.subject.toRef(),
          pool.resourceId,
          pool.currentValue,
          pool.maxValue,
          pool.visibility
        )
      );
    }

    return plan;
  }

  private changeResource(
    resource: SubjectResource,
    changeKind: ResourceMutationResult['changeKind'],
    after: ResourcePool,
    reasonCode: ReasonCode
  ): ResourceMutationResult {
    const change: ResourceMutationResult = {
      subject: this.subject.toRef(),
      resourceId: resource.id,
      changeKind,
      before: resource.pool.toData(),
      after: after.toData(),
      reasonCode: reasonCode.code,
      visibility: resource.visibility
    };

    this.apply(new ResourceStateChangedEvent(change));
    return change;
  }

  /**
   * A recovery's change of one resource. A restore that would add nothing (the resource is full, or
   * the amount is zero) changes nothing and still reports the resource, as restored.
   */
  private applyRecoveryResourceChange(
    change: RecoveryResourceChange,
    reasonCode: ReasonCode
  ): ResourceMutationResult {
    const resource = this.resource(change.resourceId);

    switch (change.mode) {
      case 'restore_to_max':
        return resource.pool.missing <= 0
          ? this.unchangedByRestore(resource, reasonCode)
          : this.restoreResource(
              change.resourceId,
              ResourceAmount.of(resource.pool.missing),
              reasonCode
            );
      case 'restore_by_amount':
        return change.amount === 0
          ? this.unchangedByRestore(resource, reasonCode)
          : this.restoreResource(change.resourceId, ResourceAmount.of(change.amount), reasonCode);
      case 'set_to_value':
        return this.setResourceValue(change.resourceId, change.value, reasonCode);
    }
  }

  private unchangedByRestore(
    resource: SubjectResource,
    reasonCode: ReasonCode
  ): ResourceMutationResult {
    return {
      subject: this.subject.toRef(),
      resourceId: resource.id,
      changeKind: 'restored',
      before: resource.pool.toData(),
      after: resource.pool.toData(),
      reasonCode: reasonCode.code,
      visibility: resource.visibility
    };
  }

  /** The active effect in the definition's exclusive slot, or `null`; throws when it rejects. */
  private occupantOf(definition: EffectDefinition): AppliedEffect | null {
    const slot = definition.exclusiveSlotKey;

    if (slot === undefined) {
      return null;
    }

    const occupant = this.activeEffects().find((effect) => effect.exclusiveSlotKey === slot);

    if (occupant && definition.exclusiveBehavior === 'reject') {
      throw new ExclusiveSlotOccupiedError(slot);
    }

    return occupant ?? null;
  }

  private ending(
    effect: AppliedEffect,
    status: EffectEnding['status'],
    endedAt: string,
    reasonCode: ReasonCode
  ): EffectEnding {
    return {
      subject: this.subject.toRef(),
      effectStateId: effect.id,
      effectId: effect.effectId,
      status,
      endedAt,
      reasonCode: reasonCode.code
    };
  }

  private replaceEffect(
    effectStateId: string,
    change: (effect: AppliedEffect) => AppliedEffect
  ): void {
    this.effects = this.effects.map((effect) =>
      effect.id === effectStateId ? change(effect) : effect
    );
  }
}
