import { describe, it } from 'vitest';
import * as z from 'zod';
import { expect } from '../../support/expect.js';
import { narrativeTools } from '../../../src/tools/narrative.js';
import { createToolRegistry } from '../../../src/tools/registry.js';
import {
  discardPendingNarrativeInfluences,
  drainPendingNarrativeInfluencesForSession,
  finalizePendingNarrativeInfluences
} from '../../../src/tools/support/narrative-influence.js';
import { seedNarrativeToolContext } from './seed-narrative-tool-context.js';

const influencePayloadSchema = z.object({
  stateIds: z.array(z.string()),
  outcomeEventId: z.number().nullable()
});

async function seedPendingInfluence() {
  const seeded = seedNarrativeToolContext();
  const registry = createToolRegistry(seeded.ctx, narrativeTools);

  await registry.execute('register_narrative_ref', {
    refKind: 'npc',
    refId: 'seer',
    displayName: 'The Seer'
  });
  await registry.execute('register_narrative_ref', {
    refKind: 'npc',
    refId: 'oracle',
    displayName: 'The Oracle'
  });

  const relationship = z.object({ id: z.string() }).parse(
    await registry.execute('upsert_relationship_state', {
      kind: 'trust',
      source: { kind: 'npc', id: 'seer' },
      target: { kind: 'npc', id: 'oracle' },
      summary: 'The seer trusts the oracle.'
    })
  );

  await registry.execute('record_narrative_influence', {
    stateIds: [relationship.id],
    summary: 'The omen redirects the party toward the sanctum.'
  });

  const { eventLog, sessionId, turn, turns } = seeded;
  const outcomeEventId = eventLog.append(
    sessionId,
    'gm_response',
    { text: 'The omen changes the party route.' },
    'public',
    { turnId: turn.id, policyVersionId: turn.policyVersionId }
  );

  turns.recordGmResponseEventId({ id: turn.id, gmResponseEventId: outcomeEventId });

  return { ...seeded, relationship, outcomeEventId };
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

describe('narrative influence lifecycle', () => {
  it('finalizes deferred narrative influence records once the turn outcome event exists', async () => {
    const { ctx, eventLog, explanations, sessionId, turn, relationship, outcomeEventId } =
      await seedPendingInfluence();

    const finalized = finalizePendingNarrativeInfluences(ctx, {
      turnId: turn.id,
      policyVersionId: turn.policyVersionId,
      outcomeEventId
    });

    expect(finalized).toEqual([
      expect.objectContaining({
        decisionKind: 'narrative_influence',
        outcomeEventId,
        stateIds: [relationship.id],
        visibility: 'owner_audit'
      })
    ]);
    expect(explanations.listByTurn(turn.id)).toEqual([
      expect.objectContaining({ outcomeEventId, stateIds: [relationship.id] })
    ]);
    expect(
      hasRecordedInfluence(eventLog.listRecent(sessionId, 2), outcomeEventId, relationship.id)
    ).toBe(true);
    expect(ctx.pendingNarrativeInfluences.listByTurn(turn.id)).toEqual([]);
  });

  it('refuses to finalize records from another policy version', async () => {
    const { ctx, turn, outcomeEventId } = await seedPendingInfluence();

    expect(() =>
      finalizePendingNarrativeInfluences(ctx, {
        turnId: turn.id,
        policyVersionId: turn.policyVersionId + 1,
        outcomeEventId
      })
    ).toThrow(
      `Cannot finalize pending narrative influence for turn ${turn.id} from policy version ${String(turn.policyVersionId)}`
    );
  });

  it('drains pending narrative influence records for completed turns on startup recovery', async () => {
    const { ctx, eventLog, explanations, sessionId, turn, relationship, outcomeEventId } =
      await seedPendingInfluence();

    const recovered = drainPendingNarrativeInfluencesForSession(ctx, sessionId);

    expect(recovered).toEqual([
      expect.objectContaining({
        decisionKind: 'narrative_influence',
        outcomeEventId,
        stateIds: [relationship.id],
        visibility: 'owner_audit'
      })
    ]);
    expect(explanations.listByTurn(turn.id)).toEqual([
      expect.objectContaining({ outcomeEventId, stateIds: [relationship.id] })
    ]);
    expect(
      hasRecordedInfluence(eventLog.listRecent(sessionId, 2), outcomeEventId, relationship.id)
    ).toBe(true);
  });

  it('discards pending records for a turn', async () => {
    const { ctx, turn } = await seedPendingInfluence();

    discardPendingNarrativeInfluences(ctx, turn.id);

    expect(ctx.pendingNarrativeInfluences.listByTurn(turn.id)).toEqual([]);
  });
});
