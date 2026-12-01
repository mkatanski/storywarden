import { describe, it } from 'vitest';
import type { SessionContext } from '@storywarden/shared/domain';
import * as z from 'zod';
import { defined, expect } from '@storywarden/shared/testing';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import { transactionRunnerOn, drizzleDatabaseOn } from '@storywarden/core/testing';
import {
  DrizzleCampaignRepository,
  DrizzleSessionRepository
} from '@storywarden/campaigns/testing';
import {
  DrizzleEventLogRepository,
  DrizzleExplanationRepository,
  DrizzleTurnRepository
} from '@storywarden/audit/testing';
import { NarrativeInfluenceService } from './narrative-influence.service';
import { DrizzlePendingNarrativeInfluenceRepository } from '../infrastructure/persistence/drizzle-pending-narrative-influence.repository';

const influencePayloadSchema = z.object({
  stateIds: z.array(z.string()),
  outcomeEventId: z.number().nullable()
});

const STATE_ID = 'rel-seer-oracle';

/**
 * A session with one started turn that recorded a pending influence on `STATE_ID`, and the turn's
 * GM response event, already linked to the turn.
 */
function seedPendingInfluence() {
  const db = createDatabase(':memory:');
  runMigrations(db);
  const drizzle = drizzleDatabaseOn(db);

  const campaignId = new DrizzleCampaignRepository(drizzle).create({
    name: 'Ashfall',
    playMode: 'solo',
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0',
    activePolicyVersion: 1
  });
  const sessionId = new DrizzleSessionRepository(drizzle).create({
    campaignId,
    title: 'Session 1'
  });
  const turns = new DrizzleTurnRepository(drizzle);
  const turn = turns.start({ sessionId, policyVersionId: 1 });
  const eventLog = new DrizzleEventLogRepository(drizzle);
  const explanations = new DrizzleExplanationRepository(drizzle);
  const pending = new DrizzlePendingNarrativeInfluenceRepository(drizzle);
  const service = new NarrativeInfluenceService(
    transactionRunnerOn(db),
    eventLog,
    explanations,
    pending
  );
  const session: SessionContext = {
    campaignId,
    system: { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' },
    sessionId
  };

  pending.enqueue({
    explanationRef: 'influence-1',
    turnId: turn.id,
    policyVersionId: turn.policyVersionId,
    stateIds: [STATE_ID],
    visibility: 'public',
    summary: 'The omen redirects the party toward the sanctum.'
  });

  const outcomeEventId = eventLog.append(
    sessionId,
    'gm_response',
    { text: 'The omen changes the party route.' },
    { visibility: 'public', turn: { turnId: turn.id, policyVersionId: turn.policyVersionId } }
  );

  turns.recordGmResponseEventId({ id: turn.id, gmResponseEventId: outcomeEventId });

  return {
    db,
    service,
    eventLog,
    explanations,
    pending,
    turns,
    session,
    sessionId,
    turn,
    outcomeEventId
  };
}

function hasRecordedInfluence(
  events: Array<{ kind: string; visibility: string; payload: unknown }>,
  outcomeEventId: number,
  stateId: string
) {
  return events.some((event) => {
    if (event.kind !== 'narrative_influence_recorded' || event.visibility !== 'public') {
      return false;
    }

    const payload = influencePayloadSchema.safeParse(event.payload);

    return (
      payload.success &&
      payload.data.outcomeEventId === outcomeEventId &&
      payload.data.stateIds[0] === stateId
    );
  });
}

describe('NarrativeInfluenceService', () => {
  it('finalizes deferred narrative influence records once the turn outcome event exists', () => {
    const { service, eventLog, explanations, pending, session, sessionId, turn, outcomeEventId } =
      seedPendingInfluence();

    const finalized = service.finalizePending(session, {
      turnId: turn.id,
      policyVersionId: turn.policyVersionId,
      outcomeEventId
    });

    expect(finalized).toEqual([
      expect.objectContaining({
        decisionKind: 'narrative_influence',
        outcomeEventId,
        stateIds: [STATE_ID],
        visibility: 'owner_audit'
      })
    ]);
    expect(explanations.listByTurn(turn.id)).toEqual([
      expect.objectContaining({ outcomeEventId, stateIds: [STATE_ID] })
    ]);
    expect(hasRecordedInfluence(eventLog.listRecent(sessionId, 2), outcomeEventId, STATE_ID)).toBe(
      true
    );
    expect(pending.listByTurn(turn.id)).toEqual([]);
  });

  it('refuses to finalize records from another policy version', () => {
    const { service, session, turn, outcomeEventId } = seedPendingInfluence();

    expect(() =>
      service.finalizePending(session, {
        turnId: turn.id,
        policyVersionId: turn.policyVersionId + 1,
        outcomeEventId
      })
    ).toThrow(
      `Cannot finalize pending narrative influence for turn ${turn.id} from policy version ${String(turn.policyVersionId)}`
    );
  });

  it('drains pending narrative influence records for completed turns on startup recovery', () => {
    const { service, eventLog, explanations, pending, session, sessionId, turn, outcomeEventId } =
      seedPendingInfluence();

    const recovered = service.drainPending(session);

    expect(recovered).toEqual([
      expect.objectContaining({
        decisionKind: 'narrative_influence',
        outcomeEventId,
        stateIds: [STATE_ID],
        visibility: 'owner_audit'
      })
    ]);
    expect(explanations.listByTurn(turn.id)).toEqual([
      expect.objectContaining({ outcomeEventId, stateIds: [STATE_ID] })
    ]);
    expect(hasRecordedInfluence(eventLog.listRecent(sessionId, 2), outcomeEventId, STATE_ID)).toBe(
      true
    );
    expect(pending.listByTurn(turn.id)).toEqual([]);
  });

  it('drains the records of a turn that failed after its response, also once its session ended', () => {
    const { db, service, explanations, pending, turns, session, sessionId, turn, outcomeEventId } =
      seedPendingInfluence();
    turns.fail({ id: turn.id, gmResponseEventId: outcomeEventId });
    db.prepare("UPDATE sessions SET status = 'closed' WHERE id = ?").run(sessionId);

    expect(service.drainPending(session)).toEqual([
      expect.objectContaining({ outcomeEventId, stateIds: [STATE_ID] })
    ]);
    expect(explanations.listByTurn(turn.id)).toEqual([
      expect.objectContaining({ outcomeEventId, stateIds: [STATE_ID] })
    ]);
    expect(pending.listByTurn(turn.id)).toEqual([]);
  });

  it('drains nothing when a record belongs to a completed turn, and keeps every record', () => {
    const { service, eventLog, pending, turns, session, sessionId, turn, outcomeEventId } =
      seedPendingInfluence();
    turns.complete({ id: turn.id, gmResponseEventId: outcomeEventId });

    expect(() => service.drainPending(session)).toThrow(`Turn ${turn.id} has already completed`);
    expect(eventLog.listRecent(sessionId).map(({ kind }) => kind)).toEqual(['gm_response']);
    expect(pending.listByTurn(turn.id)).toHaveLength(1);
  });

  it('discards pending records for a turn', () => {
    const { service, pending, turn } = seedPendingInfluence();

    service.discardPending(turn.id);

    expect(pending.listByTurn(turn.id)).toEqual([]);
  });

  it('persists one influence with the turn metadata on its event', () => {
    const { service, eventLog, pending, session, sessionId, turn, outcomeEventId } =
      seedPendingInfluence();
    const [record] = pending.listByTurn(turn.id);

    const explanation = service.persist(
      session,
      { ...defined(record, 'pending influence'), visibility: 'gm_hidden' },
      outcomeEventId,
      { turnId: turn.id, policyVersionId: turn.policyVersionId }
    );

    expect(explanation).toMatchObject({
      explanationRef: 'influence-1',
      turnId: turn.id,
      outcomeEventId,
      visibility: 'owner_audit'
    });
    expect(eventLog.listRecent(sessionId, 1)).toEqual([
      expect.objectContaining({
        eventId: explanation.eventId,
        kind: 'narrative_influence_recorded',
        visibility: 'gm_hidden',
        turnId: turn.id,
        policyVersionId: turn.policyVersionId
      })
    ]);
  });
});
