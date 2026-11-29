import { CommandBus, CommandHandler, QueryBus, type ICommandHandler } from '@nestjs/cqrs';
import { EventLogRepository, FailTurnCommand, StartTurnCommand } from '@storywarden/audit';
import type { SessionContext, TurnMetadata } from '@storywarden/shared/domain';
import { LiveSessionRuntimes } from '../live-session/live-session-runtimes';
import { GetRuntimeResourcesQuery } from '../queries/get-runtime-resources.query';
import { EnsureTurnCommand } from './ensure-turn.command';
import { rethrowAfterCleanup } from './rethrow-after-cleanup';
import { TurnChanges } from './turn-changes';

/**
 * Answers the turn in progress, or opens an implicit turn as a turn change, so two tool calls at
 * once open one turn: starts it under the campaign's active policy version, logs
 * `implicit_turn_opened` in it with the tool that opened it, for the owner's audit, and makes it
 * the session's turn in progress. An implicit turn has no player input; a log entry that cannot be
 * written fails the turn.
 */
@CommandHandler(EnsureTurnCommand)
export class EnsureTurnHandler implements ICommandHandler<EnsureTurnCommand> {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly eventLog: EventLogRepository,
    private readonly runtimes: LiveSessionRuntimes,
    private readonly turnChanges: TurnChanges
  ) {}

  execute({ session, tool }: EnsureTurnCommand): Promise<TurnMetadata> {
    return this.turnChanges.run(session, (active) =>
      active ? Promise.resolve(active.turn) : this.openImplicitTurn(session, tool)
    );
  }

  private async openImplicitTurn(session: SessionContext, tool: string): Promise<TurnMetadata> {
    const { policy } = await this.queryBus.execute(new GetRuntimeResourcesQuery(session));
    const started = await this.commandBus.execute(new StartTurnCommand(session, policy.version));
    const turn = { turnId: started.id, policyVersionId: started.policyVersionId };

    try {
      this.eventLog.append(
        session.sessionId,
        'implicit_turn_opened',
        { tool },
        { visibility: 'owner_audit', turn }
      );
    } catch (error) {
      return await rethrowAfterCleanup(error, () =>
        this.commandBus.execute(new FailTurnCommand(session, { id: turn.turnId }))
      );
    }

    this.runtimes.setActiveTurn(session, { kind: 'implicit', turn });

    return turn;
  }
}
