import type {
  CharacterEffectExpiry,
  CharacterScope,
  RecoveryStateService
} from '@storywarden/characters';
import type { RuntimeSubjectRef, SessionContext } from '@storywarden/shared/domain';
import type { ProgressionRecordDraft } from '../../domain/progression-record.types';
import type { CombatDerivedContext } from '../../domain/combat.types';
import type { CombatStateReader } from './types';

export type ProgressionSideEffectsDeps = {
  combatState: CombatStateReader;
  /** Lists the characters of the session's campaign, whose effects count down as time passes. */
  characterScope: CharacterScope;
  characterEffectExpiry: CharacterEffectExpiry;
  /** Applies a completed rest's recoveries; `rest_completed` subjects are always characters. */
  recoveryService: RecoveryStateService;
};

function normalizeNonEmptyStrings(values: readonly unknown[]) {
  return [...new Set(values)]
    .map((value) => (typeof value === 'string' ? value.trim() : ''))
    .filter((value): value is string => value.length > 0);
}

/**
 * What committed progression does to the characters of the session's campaign and to the
 * combatants: time and rounds passing expire effects; a completed rest applies its kind's
 * recoveries to each resting character.
 */
export class ProgressionSideEffects {
  constructor(private readonly deps: ProgressionSideEffectsDeps) {}

  expireEffectsAndApplyRecoveries(
    session: SessionContext,
    records: Array<ProgressionRecordDraft>
  ): void {
    for (const record of records) {
      if (record.kind === 'time_advanced') {
        this.applyEffectExpiry(
          session,
          normalizeNonEmptyStrings(this.listCharacterIds(session)).map((characterId) => ({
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
        const subjects = this.deps.combatState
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
          this.deps.recoveryService.applyRecovery(session, {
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

  private listCharacterIds(session: SessionContext): string[] {
    return this.deps.characterScope.listSummaries(session).map((summary) => summary.id);
  }

  private applyEffectExpiry(
    session: SessionContext,
    subjects: RuntimeSubjectRef[],
    context: Extract<CombatDerivedContext, { kind: 'elapsed_time' | 'step_advanced' }>
  ): void {
    for (const subject of subjects) {
      const evaluation = this.deps.characterEffectExpiry.evaluateEffectExpiry({
        subject,
        context
      });

      this.deps.characterEffectExpiry.expireEffects(session, {
        effectStateIds: evaluation.expiringEffectIds,
        durationUpdates: evaluation.durationUpdates,
        reasonCode: 'cadence_progressed'
      });
    }
  }
}
