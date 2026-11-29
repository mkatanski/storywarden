import { CommandBus, CommandHandler, QueryBus, type ICommandHandler } from '@nestjs/cqrs';
import { EventLogRepository, FailTurnCommand, StartTurnCommand } from '@storywarden/audit';
import type { TurnMetadata } from '@storywarden/shared/domain';
import { GmTurnError } from '../../domain/gm-turn.error';
import { LiveSessionRuntimes } from '../live-session/live-session-runtimes';
import { GetRuntimeResourcesQuery } from '../queries/get-runtime-resources.query';
import { OpenImplicitTurnCommand } from './open-implicit-turn.command';
import { rethrowAfterCleanup } from './rethrow-after-cleanup';

/**
 * Opens the implicit turn: starts it under the campaign's active policy version (audit refuses a
 * session that ended), logs `implicit_turn_opened` in it with the tool that opened it, for the
 * owner's audit, and makes it the session's turn in progress. An implicit turn has no player input;
 * a log entry that cannot be written fails the turn.
 */
@CommandHandler(OpenImplicitTurnCommand)
export class OpenImplicitTurnHandler implements ICommandHandler<OpenImplicitTurnCommand> {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly eventLog: EventLogRepository,
    private readonly runtimes: LiveSessionRuntimes
  ) {}

  async execute({ session, tool }: OpenImplicitTurnCommand): Promise<TurnMetadata> {
    const inProgress = this.runtimes.turnOf(session);

    if (inProgress) {
      throw GmTurnError.inProgress(inProgress.turnId);
    }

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
