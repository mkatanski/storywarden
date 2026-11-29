import { CommandBus, CommandHandler, QueryBus, type ICommandHandler } from '@nestjs/cqrs';
import {
  CompleteTurnCommand,
  EventLogRepository,
  FailTurnCommand,
  RecordGmResponseCommand,
  StartTurnCommand
} from '@storywarden/audit';
import { GetSessionQuery, UpdateRecapCommand } from '@storywarden/campaigns';
import {
  DiscardNarrativeInfluencesCommand,
  FinalizeNarrativeInfluencesCommand
} from '@storywarden/narrative';
import type { SessionContext } from '@storywarden/shared/domain';
import type { Narration } from '../api/views.types';
import { LiveSessionRuntimes } from '../live-session/live-session-runtimes';
import { GetRuntimeResourcesQuery } from '../queries/get-runtime-resources.query';
import { GetTurnContextQuery } from '../queries/get-turn-context.query';
import { PlayTurnCommand } from './play-turn.command';

/** The ids of what a turn recorded before it failed, which its failure links. */
type FailedTurn = {
  turnId: string;
  playerInputEventId: number | null;
  gmResponseEventId: number | null;
};

/**
 * The GM turn flow, one handler rather than a saga, because its steps run in order and a failure
 * marks the turn failed and reaches the caller: it starts the turn under the campaign's active
 * policy version, logs the player's input, builds the GM context, runs the GM with the turn
 * active, so every tool event carries it, logs the GM's response and records it on the turn,
 * finalizes the turn's pending narrative influences, adds the exchange to the recap, and completes
 * the turn. Any failure after the start marks the turn failed and is rethrown; a turn that fails
 * before its response discards its pending influences.
 *
 * Each write is a command of its own, which loads and writes in one synchronous segment, or an
 * audit append; the flow carries across its awaits only the ids its own writes returned.
 */
@CommandHandler(PlayTurnCommand)
export class PlayTurnHandler implements ICommandHandler<PlayTurnCommand> {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly eventLog: EventLogRepository,
    private readonly runtimes: LiveSessionRuntimes
  ) {}

  async execute({ session, input }: PlayTurnCommand): Promise<Narration> {
    const { commandBus, eventLog } = this;
    const { sessionId } = session;
    const gm = this.runtimes.gmOf(session);
    const { recap } = await this.queryBus.execute(new GetSessionQuery(sessionId));
    const { policy } = await this.queryBus.execute(new GetRuntimeResourcesQuery(session));
    const turn = await commandBus.execute(new StartTurnCommand(session, policy.version));
    const metadata = { turnId: turn.id, policyVersionId: turn.policyVersionId };
    let playerInputEventId: number | null = null;
    let gmResponseEventId: number | null = null;

    try {
      playerInputEventId = eventLog.append(
        sessionId,
        'player_input',
        { text: input },
        { visibility: 'public', turn: metadata }
      );
      this.runtimes.beginTurn(session, metadata);
      const context = await this.queryBus.execute(
        new GetTurnContextQuery(session, {
          prompt: input,
          recap,
          ...metadata
        })
      );
      const text = await gm.runTurn(input, context);

      gmResponseEventId = eventLog.append(
        sessionId,
        'gm_response',
        { text },
        { visibility: 'public', turn: metadata }
      );
      await commandBus.execute(
        new RecordGmResponseCommand(session, { id: turn.id, gmResponseEventId })
      );
      await commandBus.execute(
        new FinalizeNarrativeInfluencesCommand(session, {
          ...metadata,
          outcomeEventId: gmResponseEventId
        })
      );
      await commandBus.execute(
        new UpdateRecapCommand(session, { playerInput: input, gmResponse: text })
      );
      await commandBus.execute(
        new CompleteTurnCommand(session, { id: turn.id, playerInputEventId, gmResponseEventId })
      );

      return { text };
    } catch (error) {
      return await this.failTurn(
        session,
        { turnId: turn.id, playerInputEventId, gmResponseEventId },
        error
      );
    } finally {
      if (gmResponseEventId === null) {
        await commandBus.execute(new DiscardNarrativeInfluencesCommand(session, turn.id));
      }
      this.runtimes.endTurn(session);
    }
  }

  /** Marks the turn failed, as best-effort cleanup, and rethrows the error that failed it. */
  private async failTurn(
    session: SessionContext,
    { turnId, playerInputEventId, gmResponseEventId }: FailedTurn,
    originalError: unknown
  ): Promise<never> {
    try {
      await this.commandBus.execute(
        new FailTurnCommand(session, { id: turnId, playerInputEventId, gmResponseEventId })
      );
    } catch {
      // Preserve the original failure; turn failure is best-effort cleanup.
    }

    throw originalError;
  }
}
