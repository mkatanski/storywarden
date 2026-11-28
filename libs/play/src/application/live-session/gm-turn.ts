import type { CommandBus } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import {
  CompleteTurnCommand,
  FailTurnCommand,
  RecordGmResponseCommand,
  StartTurnCommand,
  type EventLogRepository
} from '@storywarden/audit';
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
  /** Dispatches audit's turn commands. */
  commandBus: CommandBus;
  eventLog: EventLogRepository;
  narrativeInfluenceService: NarrativeInfluenceService;
  /** The session as the turn commands and the narrative influence service take it. */
  session: SessionContext;
  state: LiveSessionState;
  gm: GmSession;
  loadRuntimeResources: () => CampaignRuntimeResources;
  buildNarrationContext: (input: NarrationContextInput) => Promise<GmRunContext>;
};

async function failTurnSafely(
  deps: Pick<GmTurnDeps, 'commandBus' | 'session'>,
  input: {
    turnId: string;
    playerInputEventId?: number | null;
    gmResponseEventId?: number | null;
  },
  originalError: unknown
): Promise<never> {
  try {
    await deps.commandBus.execute(
      new FailTurnCommand(deps.session, {
        id: input.turnId,
        playerInputEventId: input.playerInputEventId,
        gmResponseEventId: input.gmResponseEventId
      })
    );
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
  const { sessionId, sessions, commandBus, eventLog, narrativeInfluenceService, state } = deps;
  const { gm, buildNarrationContext } = deps;
  const session = sessions.get(sessionId);

  if (!session) {
    throw new Error(`Missing session: ${sessionId}`);
  }

  const runtimeResources = deps.loadRuntimeResources();
  const turn = await commandBus.execute(
    new StartTurnCommand(deps.session, runtimeResources.policy.version)
  );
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
    await commandBus.execute(
      new RecordGmResponseCommand(deps.session, { id: turn.id, gmResponseEventId })
    );
    narrativeInfluenceService.finalizePending(deps.session, {
      turnId: turn.id,
      policyVersionId: turn.policyVersionId,
      outcomeEventId: gmResponseEventId
    });

    sessions.updateRecap(sessionId, appendRecap(session.recap, input, text));

    await commandBus.execute(
      new CompleteTurnCommand(deps.session, { id: turn.id, playerInputEventId, gmResponseEventId })
    );

    return { text };
  } catch (error) {
    return await failTurnSafely(
      deps,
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
