import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { closeNarrative, openNarrative } from '../../testing/narrative-fixture';
import { DiscardNarrativeInfluencesCommand } from './discard-narrative-influences.command';
import { DrainNarrativeInfluencesCommand } from './drain-narrative-influences.command';
import { FinalizeNarrativeInfluencesCommand } from './finalize-narrative-influences.command';

afterEach(closeNarrative);

const STATE_ID = 'rel-seer-oracle';

/**
 * The narrative context with one pending influence on the fixture's turn, and the turn's GM
 * response event, already linked to the turn.
 */
async function openWithPendingInfluence() {
  const fixture = await openNarrative();
  const { turn, sessionId } = fixture;

  fixture.pendingNarrativeInfluences.enqueue({
    explanationRef: 'influence-1',
    turnId: turn.id,
    policyVersionId: turn.policyVersionId,
    stateIds: [STATE_ID],
    visibility: 'public',
    summary: 'The omen redirects the party toward the sanctum.'
  });
  const outcomeEventId = fixture.eventLog.append(
    sessionId,
    'gm_response',
    { text: 'The omen changes the party route.' },
    { visibility: 'public', turn: { turnId: turn.id, policyVersionId: turn.policyVersionId } }
  );
  fixture.turns.recordGmResponseEventId({ id: turn.id, gmResponseEventId: outcomeEventId });

  return { ...fixture, outcomeEventId };
}

describe('the pending influence commands', () => {
  it("finalize the turn's pending influences against its GM response, and delete them", async () => {
    const { commandBus, session, turn, outcomeEventId, explanations, eventLog, sessionId } =
      await openWithPendingInfluence();

    const finalized = await commandBus.execute(
      new FinalizeNarrativeInfluencesCommand(session, {
        turnId: turn.id,
        policyVersionId: turn.policyVersionId,
        outcomeEventId
      })
    );

    expect(finalized).toEqual([
      expect.objectContaining({
        explanationRef: 'influence-1',
        outcomeEventId,
        stateIds: [STATE_ID],
        visibility: 'owner_audit'
      })
    ]);
    expect(explanations.listByTurn(turn.id)).toEqual(finalized);
    expect(eventLog.listRecent(sessionId, 1)).toEqual([
      expect.objectContaining({
        kind: 'narrative_influence_recorded',
        turnId: turn.id,
        policyVersionId: turn.policyVersionId
      })
    ]);
  });

  it('refuse an influence of another policy version, and write nothing', async () => {
    const { commandBus, session, turn, outcomeEventId, explanations, pendingNarrativeInfluences } =
      await openWithPendingInfluence();

    await expect(
      commandBus.execute(
        new FinalizeNarrativeInfluencesCommand(session, {
          turnId: turn.id,
          policyVersionId: turn.policyVersionId + 1,
          outcomeEventId
        })
      )
    ).rejects.toThrow(
      `Cannot finalize pending narrative influence for turn ${turn.id} from policy version ${String(turn.policyVersionId)}`
    );
    expect(explanations.listByTurn(turn.id)).toEqual([]);
    expect(pendingNarrativeInfluences.listByTurn(turn.id)).toHaveLength(1);
  });

  it('drain the influences of turns that have a GM response', async () => {
    const { commandBus, session, turn, outcomeEventId, pendingNarrativeInfluences } =
      await openWithPendingInfluence();

    await expect(commandBus.execute(new DrainNarrativeInfluencesCommand(session))).resolves.toEqual(
      [expect.objectContaining({ outcomeEventId, stateIds: [STATE_ID] })]
    );
    expect(pendingNarrativeInfluences.listByTurn(turn.id)).toEqual([]);
  });

  it("discard a turn's pending influences without recording them", async () => {
    const { commandBus, session, turn, explanations, pendingNarrativeInfluences } =
      await openWithPendingInfluence();

    await commandBus.execute(new DiscardNarrativeInfluencesCommand(session, turn.id));

    expect(pendingNarrativeInfluences.listByTurn(turn.id)).toEqual([]);
    expect(explanations.listByTurn(turn.id)).toEqual([]);
  });
});
