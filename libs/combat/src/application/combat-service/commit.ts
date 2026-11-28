import type { ProgressionRecordDraft } from '../../domain/progression-record.types';
import type { CombatDerivedContext, CombatMutationResult } from '../../domain/combat.types';
import type { ProgressionSideEffects } from './side-effects';
import type { CombatServiceDeps } from './types';

export type ProgressionCommitterDeps = Pick<
  CombatServiceDeps,
  'sessionId' | 'progression' | 'projector' | 'eventLog' | 'getEventMetadata' | 'transaction'
> & {
  sideEffects: ProgressionSideEffects;
};

function deriveContexts(records: Array<ProgressionRecordDraft>): CombatDerivedContext[] {
  const contexts: CombatDerivedContext[] = [];

  for (const record of records) {
    if (record.kind === 'time_advanced') {
      contexts.push({
        kind: 'elapsed_time',
        unit: record.payload.unit,
        amount: record.payload.amount
      });
    }

    if (record.kind === 'round_advanced') {
      contexts.push({
        kind: 'step_advanced',
        counter: record.payload.counterKey,
        amount: record.payload.amount
      });
    }

    if (record.kind === 'rest_completed') {
      for (const recoveryId of record.payload.completionRecoveries) {
        contexts.push({
          kind: 'recovery_completed',
          recoveryId
        });
      }
    }
  }

  return contexts;
}

/**
 * Commits the records a cadence command produced: appends them (the repository validates each
 * payload against its kind), projects them, applies effect expiry and recovery, and mirrors the
 * commit to the event log, all in one transaction.
 */
export class ProgressionCommitter {
  constructor(private readonly deps: ProgressionCommitterDeps) {}

  commit(records: Array<ProgressionRecordDraft>): CombatMutationResult {
    return this.deps.transaction.run(() => {
      const metadata = this.getMetadata();
      const committed = this.deps.progression.appendBatch({
        sessionId: this.deps.sessionId,
        originTurnId: metadata.turnId,
        originPolicyVersionId: metadata.policyVersionId,
        records
      });
      const derivedContexts = deriveContexts(committed);

      this.deps.projector.applyRecords(this.deps.sessionId, committed);
      this.deps.sideEffects.expireEffectsAndApplyRecoveries(committed);
      this.deps.eventLog.append(
        this.deps.sessionId,
        'progression_committed',
        {
          committedRecords: committed.map((record) => ({
            id: record.id,
            kind: record.kind,
            scopeType: record.scopeType,
            scopeId: record.scopeId
          })),
          derivedContexts
        },
        'public',
        metadata
      );

      return {
        ok: true,
        cadence: this.deps.projector.buildSnapshot(this.deps.sessionId),
        committedRecords: committed.map((record) => ({
          id: record.id,
          kind: record.kind,
          scopeType: record.scopeType,
          scopeId: record.scopeId
        })),
        derivedContexts
      };
    });
  }

  private getMetadata() {
    const metadata = this.deps.getEventMetadata();

    if (!metadata) {
      throw new Error('Cadence mutations require active turn metadata');
    }

    return metadata;
  }
}
