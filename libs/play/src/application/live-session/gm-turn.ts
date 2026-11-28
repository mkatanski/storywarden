import type { SessionContext } from '@storywarden/shared/domain';
import type { EventLogRepository, TurnRepository } from '@storywarden/audit';
import { appendRecap, type SessionRepository } from '@storywarden/campaigns';
import type { NarrativeInfluenceService } from '@storywarden/narrative';
import type { Narration } from '../api/views.types';
import type { GmSession } from './gm/gm-session';
import type { GmRunContext } from './gm/gm.types';
import type { NarrationContextInput } from './narration-context';
import type { CampaignRuntimeResources } from './runtime-resources';
import type { LiveSessionState } from './live-session.types';

export type GmTurnDeps = {
  sessionId: string;
  sessions: SessionRepository;
  turns: TurnRepository;
  eventLog: EventLogRepository;
  narrativeInfluenceService: NarrativeInfluenceService;
  /** The session as the narrative influence service takes it, with the turn in progress. */
  session: SessionContext;
  state: LiveSessionState;
  gm: GmSession;
  loadRuntimeResources: () => CampaignRuntimeResources;
  buildNarrationContext: (input: NarrationContextInput) => Promise<GmRunContext>;
};

function failTurnSafely(
  turns: TurnRepository,
  input: {
    turnId: string;
    playerInputEventId?: number | null;
    gmResponseEventId?: number | null;
  },
  originalError: unknown
): never {
  try {
    turns.fail({
      id: input.turnId,
      playerInputEventId: input.playerInputEventId,
      gmResponseEventId: input.gmResponseEventId
    });
  } catch {
    // Preserve the original failure; turn failure is best-effort cleanup.
  }

  throw originalError;
}

/**
 * Runs one free-text turn: records the player input, narrates through the GM with this turn's
 * metadata active for tool events, then records the response, finalizes pending narrative
 * influences, updates the recap and completes the turn. Any failure marks the turn failed.
 */
export async function runGmTurn(deps: GmTurnDeps, input: string): Promise<Narration> {
  const { sessionId, sessions, turns, eventLog, narrativeInfluenceService, state } = deps;
  const { gm, buildNarrationContext } = deps;
  const session = sessions.get(sessionId);

  if (!session) {
    throw new Error(`Missing session: ${sessionId}`);
  }

  const runtimeResources = deps.loadRuntimeResources();
  const turn = turns.start({
    sessionId,
    policyVersionId: runtimeResources.policy.version
  });
  let playerInputEventId: number | null = null;
  let gmResponseEventId: number | null = null;

  try {
    playerInputEventId = eventLog.append(sessionId, 'player_input', { text: input }, 'public', {
      turnId: turn.id,
      policyVersionId: turn.policyVersionId
    });
    state.activeRuntimeTurnMetadata = {
      turnId: turn.id,
      policyVersionId: turn.policyVersionId
    };
    const context = await buildNarrationContext({
      prompt: input,
      recap: session.recap,
      turnId: turn.id,
      policyVersionId: turn.policyVersionId
    });
    const text = await gm.runTurn(input, context);

    gmResponseEventId = eventLog.append(sessionId, 'gm_response', { text }, 'public', {
      turnId: turn.id,
      policyVersionId: turn.policyVersionId
    });
    turns.recordGmResponseEventId({
      id: turn.id,
      gmResponseEventId
    });
    narrativeInfluenceService.finalizePending(deps.session, {
      turnId: turn.id,
      policyVersionId: turn.policyVersionId,
      outcomeEventId: gmResponseEventId
    });

    sessions.updateRecap(sessionId, appendRecap(session.recap, input, text));

    turns.complete({
      id: turn.id,
      playerInputEventId,
      gmResponseEventId
    });

    return { text };
  } catch (error) {
    return failTurnSafely(
      turns,
      {
        turnId: turn.id,
        playerInputEventId,
        gmResponseEventId
      },
      error
    );
  } finally {
    if (gmResponseEventId === null) {
      narrativeInfluenceService.discardPending(turn.id);
    }
    state.activeRuntimeTurnMetadata = null;
  }
}
