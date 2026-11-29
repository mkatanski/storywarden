import { CommandBus, CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import {
  CompleteTurnCommand,
  EventLogRepository,
  FailTurnCommand,
  RecordGmResponseCommand
} from '@storywarden/audit';
import { UpdateRecapCommand } from '@storywarden/campaigns';
import {
  DiscardNarrativeInfluencesCommand,
  FinalizeNarrativeInfluencesCommand
} from '@storywarden/narrative';
import type { SessionContext } from '@storywarden/shared/domain';
import { requireBegunTurn, type BegunTurn } from '../../domain/active-turn';
import type { Narration } from '../api/views.types';
import { LiveSessionRuntimes } from '../live-session/live-session-runtimes';
import { TurnChanges } from '../live-session/turn-changes';
import { CompleteGmTurnCommand } from './complete-gm-turn.command';
import { rethrowAfterCleanup } from './rethrow-after-cleanup';

/**
 * Completes the begun turn as a turn change. The turn stops being the session's turn first, so a
 * tool call from then on belongs to no begun turn. Then it logs the narration as the GM's response
 * and records it on the turn, finalizes the turn's pending narrative influences, adds the exchange
 * to the recap and completes the turn. A failure marks the turn failed and is rethrown; a turn that
 * fails before its response is logged discards its pending influences, and one that fails after
 * keeps them for the next session opening to drain.
 *
 * Each write is a command of its own, which loads and writes in one synchronous segment, or an
 * audit append; across its awaits the flow carries only the ids its own writes returned.
 */
@CommandHandler(CompleteGmTurnCommand)
export class CompleteGmTurnHandler implements ICommandHandler<CompleteGmTurnCommand> {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly eventLog: EventLogRepository,
    private readonly runtimes: LiveSessionRuntimes,
    private readonly turnChanges: TurnChanges
  ) {}

  execute({ session, narration }: CompleteGmTurnCommand): Promise<Narration> {
    return this.turnChanges.run(session, ({ turn }) =>
      this.complete(session, requireBegunTurn(turn), narration)
    );
  }

  private async complete(
    session: SessionContext,
    { turn, playerInput, playerInputEventId }: BegunTurn,
    narration: string
  ): Promise<Narration> {
    const { commandBus } = this;
    const id = turn.turnId;
    let gmResponseEventId: number | null = null;

    this.runtimes.setActiveTurn(session, undefined);

    try {
      gmResponseEventId = this.eventLog.append(
        session.sessionId,
        'gm_response',
        { text: narration },
        { visibility: 'public', turn }
      );
      await commandBus.execute(new RecordGmResponseCommand(session, { id, gmResponseEventId }));
      await commandBus.execute(
        new FinalizeNarrativeInfluencesCommand(session, {
          ...turn,
          outcomeEventId: gmResponseEventId
        })
      );
      await commandBus.execute(
        new UpdateRecapCommand(session, { playerInput, gmResponse: narration })
      );
      await commandBus.execute(
        new CompleteTurnCommand(session, { id, playerInputEventId, gmResponseEventId })
      );

      return { text: narration };
    } catch (error) {
      const failed = { id, playerInputEventId, gmResponseEventId };

      return await rethrowAfterCleanup(error, () =>
        commandBus.execute(new FailTurnCommand(session, failed))
      );
    } finally {
      if (gmResponseEventId === null) {
        await commandBus.execute(new DiscardNarrativeInfluencesCommand(session, id));
      }
    }
  }
}
