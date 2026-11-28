import type { ProgressionRecordDraft } from '../../domain/progression-record.types';
import type { CadenceDerivedContext } from '../../domain/combat.types';
import type { RuntimeSubjectRef } from '@storywarden/shared/domain';
import type { CadenceServiceDeps } from './types';

export type ProgressionSideEffectsDeps = Pick<
  CadenceServiceDeps,
  'cadenceState' | 'listCharacterIds' | 'effectService' | 'recoveryService'
>;

function normalizeNonEmptyStrings(values: readonly unknown[]) {
  return [...new Set(values)]
    .map((value) => (typeof value === 'string' ? value.trim() : ''))
    .filter((value): value is string => value.length > 0);
}

/**
 * What committed progression does to actors: time and rounds passing expire effects; a completed
 * rest applies its kind's recoveries to each resting character.
 */
export class ProgressionSideEffects {
  constructor(private readonly deps: ProgressionSideEffectsDeps) {}

  expireEffectsAndApplyRecoveries(records: Array<ProgressionRecordDraft>): void {
    for (const record of records) {
      if (record.kind === 'time_advanced') {
        this.applyEffectExpiry(
          normalizeNonEmptyStrings(this.deps.listCharacterIds()).map((characterId) => ({
            kind: 'character' as const,
            id: characterId
          })),
          {
            kind: 'elapsed_time',
            unit: record.payload.unit,
            amount: record.payload.amount
          }
        );
        continue;
      }

      if (record.kind === 'round_advanced') {
        const subjects = this.deps.cadenceState
          .listEncounterCombatants(record.scopeId)
          .map((combatant) => combatant.subject);

        this.applyEffectExpiry(subjects, {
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
          this.deps.recoveryService.applyRecovery({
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
    subjects: RuntimeSubjectRef[],
    context: Extract<CadenceDerivedContext, { kind: 'elapsed_time' | 'step_advanced' }>
  ): void {
    for (const subject of subjects) {
      const evaluation = this.deps.effectService.evaluateEffectExpiry({
        subject,
        context
      });

      this.deps.effectService.expireEffects({
        effectStateIds: evaluation.expiringEffectIds,
        durationUpdates: evaluation.durationUpdates,
        reasonCode: 'cadence_progressed'
      });
    }
  }
}
