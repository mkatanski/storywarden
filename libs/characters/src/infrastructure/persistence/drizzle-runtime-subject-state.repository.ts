import { Injectable } from '@nestjs/common';
import type { RuntimeSubjectRef } from '@storywarden/shared/domain';
import { DrizzleDatabase } from '@storywarden/core/database';
import { RuntimeSubjectStateRepository } from '../../application/ports/runtime-subject-state.repository';
import { CharacterStateReconciledEvent } from '../../domain/events/character-state-reconciled.event';
import { EffectAppliedEvent } from '../../domain/events/effect-applied.event';
import { EffectDurationChangedEvent } from '../../domain/events/effect-duration-changed.event';
import { EffectEndedEvent } from '../../domain/events/effect-ended.event';
import { RecoveryAppliedEvent } from '../../domain/events/recovery-applied.event';
import { ResourceReconciledEvent } from '../../domain/events/resource-reconciled.event';
import { ResourceStateChangedEvent } from '../../domain/events/resource-state-changed.event';
import { RuntimeSubjectStateDiscardedEvent } from '../../domain/events/runtime-subject-state-discarded.event';
import {
  RuntimeSubjectState,
  type RuntimeSubjectStateEvent
} from '../../domain/runtime-subject-state';
import { DrizzleRuntimeSubjectEffectRepository } from './drizzle-runtime-subject-effect.repository';
import { DrizzleRuntimeSubjectResourceRepository } from './drizzle-runtime-subject-resource.repository';

/**
 * The runtime state of each subject in `runtime_subject_resource_states` and
 * `runtime_subject_effect_states`, on the Drizzle client `DatabaseModule` provides, through the
 * two tables' adapters. Saving writes one statement per event, in order, so a superseded effect
 * leaves its exclusive slot before the effect that superseded it takes it.
 */
@Injectable()
export class DrizzleRuntimeSubjectStateRepository extends RuntimeSubjectStateRepository {
  private readonly resources: DrizzleRuntimeSubjectResourceRepository;
  private readonly effects: DrizzleRuntimeSubjectEffectRepository;

  constructor(database: DrizzleDatabase) {
    super();
    this.resources = new DrizzleRuntimeSubjectResourceRepository(database);
    this.effects = new DrizzleRuntimeSubjectEffectRepository(database);
  }

  override load(subject: RuntimeSubjectRef): RuntimeSubjectState {
    return RuntimeSubjectState.restore(
      subject,
      this.resources.listBySubject(subject),
      this.effects.listActiveBySubject(subject)
    );
  }

  override save(state: RuntimeSubjectState): void {
    for (const event of state.getUncommittedEvents()) {
      this.write(event);
    }
  }

  /** The one statement that stores what `event` changed, if it changed anything. */
  private write(event: RuntimeSubjectStateEvent): void {
    if (event instanceof ResourceStateChangedEvent) {
      const { change } = event;

      this.resources.upsert({
        subject: change.subject,
        resourceId: change.resourceId,
        currentValue: change.after.currentValue,
        maxValue: change.after.maxValue,
        visibility: change.visibility
      });
    } else if (event instanceof ResourceReconciledEvent) {
      this.resources.upsert({
        subject: event.subject,
        resourceId: event.resourceId,
        currentValue: event.currentValue,
        maxValue: event.maxValue,
        visibility: event.visibility
      });
    } else if (event instanceof EffectAppliedEvent) {
      const { application } = event;

      this.effects.create({
        id: application.effectStateId,
        subject: application.subject,
        effectId: application.effectId,
        status: 'active',
        visibility: application.visibility,
        ...(application.exclusiveSlotKey === null
          ? {}
          : { exclusiveSlotKey: application.exclusiveSlotKey }),
        durationJson: JSON.stringify(application.duration),
        stateJson: JSON.stringify(application.state),
        appliedAt: application.appliedAt
      });
    } else if (event instanceof EffectEndedEvent) {
      const { ending } = event;

      this.effects.updateStatus({
        id: ending.effectStateId,
        status: ending.status,
        endedAt: ending.endedAt
      });
    } else if (event instanceof EffectDurationChangedEvent) {
      this.effects.updateDuration({
        id: event.effectStateId,
        durationJson: JSON.stringify(event.duration)
      });
    } else if (
      event instanceof RecoveryAppliedEvent ||
      event instanceof CharacterStateReconciledEvent
    ) {
      // A recovery or a reconciliation writes nothing of its own: its changes came first.
    } else if (event instanceof RuntimeSubjectStateDiscardedEvent) {
      this.resources.deleteBySubject(event.subject);
      this.effects.deleteBySubject(event.subject);
    } else {
      // An event the state applies says here what it writes, or this does not compile.
      const unwritten: never = event;
      return unwritten;
    }
  }
}
