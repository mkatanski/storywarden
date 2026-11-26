import type { CadenceDerivedContext } from '../types.js';
import type { RuntimeSubjectRef } from '../../runtime-subjects/types.js';
import { parseCharacterSubjects } from './rest-subjects.js';
import type { CadenceServiceInput, ProgressionRecordDraft } from './types.js';

export type CadenceSideEffectDeps = Pick<
  CadenceServiceInput,
  'cadenceState' | 'listCharacterIds' | 'effectService' | 'recoveryService'
>;

function normalizeNonEmptyStrings(values: readonly unknown[]) {
  return [...new Set(values)]
    .map((value) => (typeof value === 'string' ? value.trim() : ''))
    .filter((value): value is string => value.length > 0);
}

function applyEffectExpiry(
  deps: CadenceSideEffectDeps,
  subjects: RuntimeSubjectRef[],
  context: Extract<CadenceDerivedContext, { kind: 'elapsed_time' | 'step_advanced' }>
) {
  for (const subject of subjects) {
    const evaluation = deps.effectService.evaluateEffectExpiry({
      subject,
      context
    });

    deps.effectService.expireEffects({
      effectStateIds: evaluation.expiringEffectIds,
      durationUpdates: evaluation.durationUpdates,
      reasonCode: 'cadence_progressed'
    });
  }
}

// Time and rounds passing expire effects; a completed rest applies its kind's recoveries to each
// resting character.
export function expireEffectsAndApplyRecoveries(
  deps: CadenceSideEffectDeps,
  records: Array<ProgressionRecordDraft>
) {
  for (const record of records) {
    if (record.kind === 'time_advanced') {
      applyEffectExpiry(
        deps,
        normalizeNonEmptyStrings(deps.listCharacterIds()).map((characterId) => ({
          kind: 'character' as const,
          id: characterId
        })),
        {
          kind: 'elapsed_time',
          unit: String(record.payload.unit),
          amount: Number(record.payload.amount)
        }
      );
      continue;
    }

    if (record.kind === 'round_advanced') {
      const subjects = deps.cadenceState
        .listEncounterCombatants(record.scopeId)
        .map((combatant) => combatant.subject);

      applyEffectExpiry(deps, subjects, {
        kind: 'step_advanced',
        counter: String(record.payload.counterKey),
        amount: Number(record.payload.amount)
      });
      continue;
    }

    if (record.kind !== 'rest_completed') {
      continue;
    }

    const completionRecoveries = Array.isArray(record.payload.completionRecoveries)
      ? record.payload.completionRecoveries.map((value) => String(value))
      : [];
    const subjects = parseCharacterSubjects(record.payload.subjects);

    for (const subject of subjects) {
      for (const recoveryId of completionRecoveries) {
        deps.recoveryService.applyRecovery({
          subject,
          recoveryId,
          context: {
            elapsed: {
              unit: String(record.payload.elapsedUnit),
              amount: Number(record.payload.elapsedAmount)
            },
            interrupted: Boolean(record.payload.interrupted)
          },
          reasonCode: 'rest_completed'
        });
      }
    }
  }
}
