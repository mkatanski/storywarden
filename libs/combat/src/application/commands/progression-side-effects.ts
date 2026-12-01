import { Injectable } from '@nestjs/common';
import {
  CharacterEffectExpiry,
  RecoveryStateService,
  RuntimeSubjectScope
} from '@storywarden/characters';
import type { RuntimeSubjectRef, SessionContext } from '@storywarden/shared/domain';
import type { CombatDerivedContext } from '../../domain/combat.types';
import type { ProgressionRecordDraft } from '../../domain/progression-record.types';
import { CombatStateRepository } from '../ports/combat-state.repository';

/**
 * What committed progression does to the session's runtime subjects: time passing counts down and
 * expires the effects of every subject in the session's play, the campaign's characters and the
 * session's active encounter entities, in combat or not; a round advancing does the same for the
 * encounter's combatants; a completed rest applies its kind's recoveries to each resting
 * character. The combat commands run it after saving, in their transaction and in the records'
 * order, so a failure here rolls the change back.
 */
@Injectable()
export class ProgressionSideEffects {
  constructor(
    private readonly state: CombatStateRepository,
    /** Lists the session's subjects whose effects count down as time passes. */
    private readonly subjects: RuntimeSubjectScope,
    private readonly characterEffectExpiry: CharacterEffectExpiry,
    /**
     * Applies a completed rest's recoveries. `rest_completed` subjects are always characters:
     * `start_rest` takes only character subjects, and the stored `rest_started` and
     * `rest_completed` records hold only character subjects, so a rest never reaches an encounter
     * entity, whose effects still count down with time.
     */
    private readonly recoveryService: RecoveryStateService
  ) {}

  expireEffectsAndApplyRecoveries(
    session: SessionContext,
    records: Array<ProgressionRecordDraft>
  ): void {
    for (const record of records) {
      if (record.kind === 'time_advanced') {
        this.applyEffectExpiry(session, this.subjects.listActive(session), {
          kind: 'elapsed_time',
          unit: record.payload.unit,
          amount: record.payload.amount
        });
        continue;
      }

      // The round's combatants as the projected state holds them after the save, in roster order.
      if (record.kind === 'round_advanced') {
        const subjects = this.state
          .listEncounterCombatants(record.scopeId)
          .map((combatant) => combatant.subject);

        this.applyEffectExpiry(session, subjects, {
          kind: 'step_advanced',
          counter: record.payload.counterKey,
          amount: record.payload.amount
        });
        continue;
      }

      if (record.kind !== 'rest_completed') {
        continue;
      }

      const { subjects, completionRecoveries, elapsedUnit, elapsedAmount, interrupted } =
        record.payload;

      for (const subject of subjects) {
        for (const recoveryId of completionRecoveries) {
          this.recoveryService.applyRecovery(session, {
            subject,
            recoveryId,
            context: {
              elapsed: {
                unit: elapsedUnit,
                amount: elapsedAmount
              },
              interrupted
            },
            reasonCode: 'rest_completed'
          });
        }
      }
    }
  }

  private applyEffectExpiry(
    session: SessionContext,
    subjects: RuntimeSubjectRef[],
    context: Extract<CombatDerivedContext, { kind: 'elapsed_time' | 'step_advanced' }>
  ): void {
    for (const subject of subjects) {
      const evaluation = this.characterEffectExpiry.evaluateEffectExpiry({
        subject,
        context
      });

      this.characterEffectExpiry.expireEffects(session, {
        effectStateIds: evaluation.expiringEffectIds,
        durationUpdates: evaluation.durationUpdates,
        reasonCode: 'cadence_progressed'
      });
    }
  }
}
