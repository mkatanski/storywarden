import type { GmRunContext } from '../../gm/types.js';
import type { Storage } from '../../runtime/index.js';
import { appendRecap } from '../../session/support.js';
import type { ToolContext } from '../../tools/context.js';
import type { ToolRegistry } from '../../tools/registry.js';
import {
  discardPendingNarrativeInfluences,
  finalizePendingNarrativeInfluences
} from '../../tools/support/narrative-influence.js';
import type { NarrationContextInput } from './narration-context.js';
import type { CampaignRuntimeResources } from './runtime-resources.js';
import type { LiveSessionState, NarrationRunner, SessionInputResult } from './types.js';

export type GmTurnDeps = {
  sessionId: string;
  sessions: Storage['repos']['sessions'];
  turns: Storage['repos']['turns'];
  eventLog: Storage['eventLog'];
  toolContext: ToolContext;
  registry: ToolRegistry;
  state: LiveSessionState;
  runNarration: NarrationRunner;
  loadRuntimeResources: () => CampaignRuntimeResources;
  buildNarrationContext: (input: NarrationContextInput) => GmRunContext;
};

function failTurnSafely(
  turns: Storage['repos']['turns'],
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
export async function runGmTurn(deps: GmTurnDeps, input: string): Promise<SessionInputResult> {
  const { sessionId, sessions, turns, eventLog, toolContext, registry, state } = deps;
  const { runNarration, buildNarrationContext } = deps;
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
    const context = buildNarrationContext({
      prompt: input,
      recap: session.recap,
      turnId: turn.id,
      policyVersionId: turn.policyVersionId
    });
    const output = await runNarration(input, context, { registry });

    gmResponseEventId = eventLog.append(sessionId, 'gm_response', { text: output }, 'public', {
      turnId: turn.id,
      policyVersionId: turn.policyVersionId
    });
    turns.recordGmResponseEventId({
      id: turn.id,
      gmResponseEventId
    });
    finalizePendingNarrativeInfluences(toolContext, {
      turnId: turn.id,
      policyVersionId: turn.policyVersionId,
      outcomeEventId: gmResponseEventId
    });

    sessions.updateRecap(sessionId, appendRecap(session.recap, input, output));

    turns.complete({
      id: turn.id,
      playerInputEventId,
      gmResponseEventId
    });

    return { output };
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
      discardPendingNarrativeInfluences(toolContext, turn.id);
    }
    state.activeRuntimeTurnMetadata = null;
  }
}
