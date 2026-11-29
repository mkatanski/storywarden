import { Injectable } from '@nestjs/common';
import { EventPublisher } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { TransactionRunner } from '@storywarden/core/database';
import type { SessionContext, TurnMetadata } from '@storywarden/shared/domain';
import { promiseTry } from '@storywarden/shared/util';
import type { CombatSession } from '../../domain/combat-session';
import type {
  CombatDefinitionsDocument,
  CombatDerivedContext,
  CombatMutationResult
} from '../../domain/combat.types';
import type { ProgressionRecord } from '../../domain/progression-record.types';
import { pinnedCombatDefinitions } from '../pinned-combat-definitions';
import { CombatSessionRepository } from '../ports/combat-session.repository';
import { CombatStateRepository } from '../ports/combat-state.repository';
import { CombatSystemSource } from '../ports/combat-system-source.port';
import { readCombatSnapshot } from '../queries/read-combat-snapshot';
import { ProgressionSideEffects } from './progression-side-effects';

/** One change of a session's combat: a domain method of the session, given the definitions. */
export type CombatChange = (combat: CombatSession, definitions: CombatDefinitionsDocument) => void;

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

function deriveContexts(records: readonly ProgressionRecord[]): CombatDerivedContext[] {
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
 * Runs one change of a session's combat for a command handler. In one synchronous transaction it
 * loads the session, applies the change, saves the session's new events as progression records
 * of the turn in progress (which updates the projected state), runs their side effects on the
 * characters, mirrors the commit to the event log and reads the snapshot back. After the commit it
 * publishes the events. The definitions are read before the transaction: no call changes them.
 *
 * Nothing between the load and the save awaits, so no other tool call can run in between: the MCP
 * SDK runs pipelined calls concurrently at every `await`, and a session loaded before one and
 * saved after it would overwrite the change another call saved meanwhile.
 */
@Injectable()
export class CombatChanges {
  constructor(
    private readonly sessions: CombatSessionRepository,
    private readonly state: CombatStateRepository,
    private readonly systems: CombatSystemSource,
    private readonly sideEffects: ProgressionSideEffects,
    private readonly eventLog: EventLogRepository,
    private readonly transactions: TransactionRunner,
    private readonly publisher: EventPublisher
  ) {}

  run(session: SessionContext, change: CombatChange): Promise<CombatMutationResult> {
    return promiseTry(() => {
      const definitions = pinnedCombatDefinitions(this.systems, session);
      const { combat, result } = this.transactions.run(() => {
        const loaded = this.publisher.mergeObjectContext(this.sessions.load(session.sessionId));

        change(loaded, definitions);

        return { combat: loaded, result: this.commit(session, loaded, definitions) };
      });

      combat.commit();

      return result;
    });
  }

  private commit(
    session: SessionContext,
    combat: CombatSession,
    definitions: CombatDefinitionsDocument
  ): CombatMutationResult {
    const turn = requireTurn(session);
    const committed = this.sessions.save(combat, turn);
    const committedRecords = committed.map((record) => ({
      id: record.id,
      kind: record.kind,
      scopeType: record.scopeType,
      scopeId: record.scopeId
    }));
    const derivedContexts = deriveContexts(committed);

    this.sideEffects.expireEffectsAndApplyRecoveries(session, committed);
    this.eventLog.append(
      session.sessionId,
      'progression_committed',
      { committedRecords, derivedContexts },
      { visibility: 'public', turn }
    );

    return {
      ok: true,
      cadence: readCombatSnapshot(this.state, definitions, session.sessionId),
      committedRecords,
      derivedContexts
    };
  }
}
