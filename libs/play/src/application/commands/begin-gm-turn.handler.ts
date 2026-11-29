import { CommandBus, CommandHandler, QueryBus, type ICommandHandler } from '@nestjs/cqrs';
import { EventLogRepository, FailTurnCommand, StartTurnCommand } from '@storywarden/audit';
import { GetSessionQuery } from '@storywarden/campaigns';
import type { SessionContext, TurnMetadata } from '@storywarden/shared/domain';
import { buildGmTurnBrief } from '../live-session/gm/gm-brief';
import { LiveSessionRuntimes } from '../live-session/live-session-runtimes';
import { TurnChanges } from '../live-session/turn-changes';
import { GetRuntimeResourcesQuery } from '../queries/get-runtime-resources.query';
import { GetTurnContextQuery } from '../queries/get-turn-context.query';
import { BeginGmTurnCommand, type BegunGmTurn } from './begin-gm-turn.command';
import { FailGmTurnCommand } from './fail-gm-turn.command';
import { rethrowAfterCleanup } from './rethrow-after-cleanup';

/** A turn just started, and the session's recap from before it, which its brief carries. */
type StartedGmTurn = { turn: TurnMetadata; recap: string };

/**
 * Begins the turn as a turn change, so a begun turn or a begun step of the opening or wrap-up
 * refuses it and an implicit turn ends first: reads the session's recap and its runtime resources,
 * starts the turn under the campaign's active policy version (audit refuses a session that ended),
 * logs the player's input in it and makes it the session's turn in progress. Then builds the turn's
 * GM context and its brief. An input that cannot be logged, or a brief that cannot be built, fails
 * the turn it began.
 */
@CommandHandler(BeginGmTurnCommand)
export class BeginGmTurnHandler implements ICommandHandler<BeginGmTurnCommand> {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly eventLog: EventLogRepository,
    private readonly runtimes: LiveSessionRuntimes,
    private readonly turnChanges: TurnChanges
  ) {}

  async execute({ session, input }: BeginGmTurnCommand): Promise<BegunGmTurn> {
    const { turn, recap } = await this.turnChanges.beginning(session, () =>
      this.startTurn(session, input)
    );

    try {
      const context = await this.queryBus.execute(
        new GetTurnContextQuery(session, { prompt: input, recap })
      );

      return { turn, brief: buildGmTurnBrief(context, input) };
    } catch (error) {
      return await rethrowAfterCleanup(error, () =>
        this.commandBus.execute(new FailGmTurnCommand(session, turn.turnId))
      );
    }
  }

  private async startTurn(session: SessionContext, input: string): Promise<StartedGmTurn> {
    const { sessionId } = session;
    const { recap } = await this.queryBus.execute(new GetSessionQuery(sessionId));
    const { policy } = await this.queryBus.execute(new GetRuntimeResourcesQuery(session));
    const started = await this.commandBus.execute(new StartTurnCommand(session, policy.version));
    const turn = { turnId: started.id, policyVersionId: started.policyVersionId };

    try {
      const playerInputEventId = this.eventLog.append(
        sessionId,
        'player_input',
        { text: input },
        { visibility: 'public', turn }
      );

      this.runtimes.setActiveTurn(session, {
        kind: 'begun',
        turn,
        playerInput: input,
        playerInputEventId
      });
    } catch (error) {
      return await rethrowAfterCleanup(error, () =>
        this.commandBus.execute(new FailTurnCommand(session, { id: turn.turnId }))
      );
    }

    return { turn, recap };
  }
}
