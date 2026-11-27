import { describe, it } from 'vitest';
import * as z from 'zod';
import { defined } from '../../support/defined.js';
import { expect } from '../../support/expect.js';
import { createDatabase, runInTransaction, runMigrations } from '#infra/db/database.js';
import { SqliteCampaignRepository } from '#domains/campaign/campaign-repository.js';
import { SqliteSessionRepository } from '#domains/campaign/sessions/session-repository.js';
import { SqliteEventLog } from '#domains/audit/event-log.js';
import { SqliteExplanationRepository } from '#domains/audit/explanation-repository.js';
import { SqliteTurnRepository } from '#domains/audit/turn-repository.js';
import { NarrativeInfluenceService } from '#domains/narrative/narrative-influence-service.js';
import { SqlitePendingNarrativeInfluenceRepository } from '#domains/narrative/pending-narrative-influence-repository.js';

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

  const campaignId = new SqliteCampaignRepository(db).create({
    name: 'Ashfall',
    playMode: 'solo',
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0',
    activePolicyVersion: 1
  });
  const sessionId = new SqliteSessionRepository(db).create({ campaignId, title: 'Session 1' });
  const turns = new SqliteTurnRepository(db);
  const turn = turns.start({ sessionId, policyVersionId: 1 });
  const eventLog = new SqliteEventLog(db);
  const explanations = new SqliteExplanationRepository(db);
  const pending = new SqlitePendingNarrativeInfluenceRepository(db);
  const service = new NarrativeInfluenceService({
    sessionId,
    transaction: (work) => runInTransaction(db, work),
    eventLog,
    explanations,
    pending
  });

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
    'public',
    { turnId: turn.id, policyVersionId: turn.policyVersionId }
  );

  turns.recordGmResponseEventId({ id: turn.id, gmResponseEventId: outcomeEventId });

  return { service, eventLog, explanations, pending, sessionId, turn, outcomeEventId };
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
    const { service, eventLog, explanations, pending, sessionId, turn, outcomeEventId } =
      seedPendingInfluence();

    const finalized = service.finalizePending({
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
    const { service, turn, outcomeEventId } = seedPendingInfluence();

    expect(() =>
      service.finalizePending({
        turnId: turn.id,
        policyVersionId: turn.policyVersionId + 1,
        outcomeEventId
      })
    ).toThrow(
      `Cannot finalize pending narrative influence for turn ${turn.id} from policy version ${String(turn.policyVersionId)}`
    );
  });

  it('drains pending narrative influence records for completed turns on startup recovery', () => {
    const { service, eventLog, explanations, pending, sessionId, turn, outcomeEventId } =
      seedPendingInfluence();

    const recovered = service.drainPending();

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

  it('discards pending records for a turn', () => {
    const { service, pending, turn } = seedPendingInfluence();

    service.discardPending(turn.id);

    expect(pending.listByTurn(turn.id)).toEqual([]);
  });

  it('persists one influence with the turn metadata on its event', () => {
    const { service, eventLog, pending, sessionId, turn, outcomeEventId } = seedPendingInfluence();
    const [record] = pending.listByTurn(turn.id);

    const explanation = service.persist(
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
