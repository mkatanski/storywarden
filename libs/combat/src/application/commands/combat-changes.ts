import type { EventLogRepository } from '@storywarden/audit';
import type { SessionContext, TurnMetadata } from '@storywarden/shared/domain';
import type { TransactionRunner } from '@storywarden/core/database';
import type { ProgressionRecordDraft } from '../../domain/progression-record.types';
import type { CombatDerivedContext, CombatMutationResult } from '../../domain/combat.types';
import type { CombatProjector } from '../combat-projector';
import type { ProgressionRepository } from '../ports/progression.repository';
import type { ProgressionSideEffects } from './side-effects';
import type { CombatCall } from './types';

export type ProgressionCommitterDeps = {
  progression: ProgressionRepository;
  projector: CombatProjector;
  eventLog: EventLogRepository;
  transaction: TransactionRunner;
  sideEffects: ProgressionSideEffects;
};

/**
 * The turn the records and their event belong to; a mutation outside a turn is refused. The turn
 * is read once, because reading it may read the session's turn context file.
 */
function requireTurn(session: SessionContext): TurnMetadata {
  const { turn } = session;

  if (!turn) {
    throw new Error('Cadence mutations require active turn metadata');
  }

  return turn;
}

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
 * Commits the records a combat command produced: appends them (the repository validates each
 * payload against its kind), projects them, applies effect expiry and recovery, and mirrors the
 * commit to the event log, all in one transaction.
 */
export class ProgressionCommitter {
  constructor(private readonly deps: ProgressionCommitterDeps) {}

  commit(call: CombatCall, records: Array<ProgressionRecordDraft>): CombatMutationResult {
    const { session, definitions } = call;

    return this.deps.transaction.run(() => {
      const metadata = requireTurn(session);
      const committed = this.deps.progression.appendBatch({
        sessionId: session.sessionId,
        originTurnId: metadata.turnId,
        originPolicyVersionId: metadata.policyVersionId,
        records
      });
      const derivedContexts = deriveContexts(committed);

      this.deps.projector.applyRecords(session.sessionId, committed);
      this.deps.sideEffects.expireEffectsAndApplyRecoveries(session, committed);
      this.deps.eventLog.append(
        session.sessionId,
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
        cadence: this.deps.projector.buildSnapshot(session.sessionId, definitions),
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
}
