import { Injectable } from '@nestjs/common';
import {
  CharacterEffectExpiry,
  CharacterScope,
  RecoveryStateService
} from '@storywarden/characters';
import type { RuntimeSubjectRef, SessionContext } from '@storywarden/shared/domain';
import type { CombatDerivedContext } from '../../domain/combat.types';
import type { ProgressionRecordDraft } from '../../domain/progression-record.types';
import { CombatStateRepository } from '../ports/combat-state.repository';

function normalizeNonEmptyStrings(values: readonly unknown[]) {
  return [...new Set(values)]
    .map((value) => (typeof value === 'string' ? value.trim() : ''))
    .filter((value): value is string => value.length > 0);
}

/**
 * What committed progression does to the characters of the session's campaign and to the
 * combatants: time and rounds passing expire effects; a completed rest applies its kind's
 * recoveries to each resting character. The combat commands run it after saving, in their
 * transaction and in the records' order, so a failure here rolls the change back.
 */
@Injectable()
export class ProgressionSideEffects {
  constructor(
    private readonly state: CombatStateRepository,
    /** Lists the characters of the session's campaign, whose effects count down as time passes. */
    private readonly characterScope: CharacterScope,
    private readonly characterEffectExpiry: CharacterEffectExpiry,
    /** Applies a completed rest's recoveries; `rest_completed` subjects are always characters. */
    private readonly recoveryService: RecoveryStateService
  ) {}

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

  private listCharacterIds(session: SessionContext): string[] {
    return this.characterScope.listSummaries(session).map((summary) => summary.id);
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
