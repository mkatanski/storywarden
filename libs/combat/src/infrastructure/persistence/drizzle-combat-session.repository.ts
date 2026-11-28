import { Injectable } from '@nestjs/common';
import { TransactionRunner } from '@storywarden/core/database';
import type { TurnMetadata } from '@storywarden/shared/domain';
import { CombatSessionRepository } from '../../application/ports/combat-session.repository';
import { CombatStateRepository } from '../../application/ports/combat-state.repository';
import { ProgressionRepository } from '../../application/ports/progression.repository';
import { CombatSession } from '../../domain/combat-session';
import type { ProgressionRecord } from '../../domain/progression-record.types';
import { detachedCombatants } from './drizzle-combat-session-repository/detached-combatants';
import { writeReadModelChanges } from './drizzle-combat-session-repository/read-model-changes';
import { toProgressionRecordDraft, toRecordedEvent } from './progression-event.mapper';

/**
 * The combat of every session on the Drizzle adapters of its two stores: the progression records,
 * its events, and the projected combat state, its read model. Loading replays the session's
 * records; saving appends the new events as records and writes the rows they change, in one
 * transaction.
 */
@Injectable()
export class DrizzleCombatSessionRepository extends CombatSessionRepository {
  constructor(
    private readonly progression: ProgressionRepository,
    private readonly state: CombatStateRepository,
    private readonly transactions: TransactionRunner
  ) {
    super();
  }

  override load(sessionId: string): CombatSession {
    const session = new CombatSession(sessionId);

    session.loadFromHistory(this.progression.listBySession(sessionId).map(toRecordedEvent));

    // The detachments happened after the records that added the combatants, and no later record
    // names a detached combatant but one that adds it again, which brings its row back; so they
    // replay last, at the session's version.
    const detachments = detachedCombatants(session, this.state);

    if (detachments.length > 0) {
      session.loadFromHistory(detachments.map((event) => ({ position: session.version, event })));
    }

    return session;
  }

  override save(session: CombatSession, origin: TurnMetadata): ProgressionRecord[] {
    const events = session.getUncommittedEvents();

    return this.transactions.run(() => {
      const committed = this.progression.appendBatch({
        sessionId: session.id,
        afterSequence: session.version,
        originTurnId: origin.turnId,
        originPolicyVersionId: origin.policyVersionId,
        records: events.map(toProgressionRecordDraft)
      });

      writeReadModelChanges(
        this.state,
        session,
        events,
        committed.at(-1)?.sequence ?? session.version
      );

      return committed;
    });
  }
}
