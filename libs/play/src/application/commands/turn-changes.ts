import { Injectable } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import { CompleteTurnCommand } from '@storywarden/audit';
import { DiscardNarrativeInfluencesCommand } from '@storywarden/narrative';
import type { SessionContext } from '@storywarden/shared/domain';
import { implicitTurnToEnd, type ActiveTurn, type ImplicitTurn } from '../../domain/active-turn';
import { LiveSessionRuntimes } from '../live-session/live-session-runtimes';

/**
 * The changes of a live session's turn in progress, which play's turn and lifecycle commands make.
 * Each runs as a turn change of the session's runtime, after the changes queued before it, so a turn
 * begun while a tool call opens an implicit one, or two tool calls at once, leave one turn in
 * progress, never a turn that no one ends.
 */
@Injectable()
export class TurnChanges {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly runtimes: LiveSessionRuntimes
  ) {}

  /** Runs `change` with the turn in progress once the session's earlier turn changes settled. */
  run<T>(
    session: SessionContext,
    change: (active: ActiveTurn | undefined) => Promise<T>
  ): Promise<T> {
    return this.runtimes.changeTurn(session, change);
  }

  /**
   * Runs `step` outside any turn: beginning a turn, or the session's opening or wrap-up. A begun turn
   * in progress refuses it; an implicit turn in progress ends first.
   */
  outsideTurns<T>(session: SessionContext, step: () => Promise<T>): Promise<T> {
    return this.run(session, async (active) => {
      const implicit = implicitTurnToEnd(active);

      if (implicit) {
        await this.endImplicitTurn(session, implicit);
      }

      return await step();
    });
  }

  /**
   * Ends an implicit turn: it stops being the session's turn, completes with neither input nor
   * response, and the influences it left pending go, as for any turn that ends without a response.
   */
  private async endImplicitTurn(session: SessionContext, { turn }: ImplicitTurn): Promise<void> {
    this.runtimes.setActiveTurn(session, undefined);

    try {
      await this.commandBus.execute(new CompleteTurnCommand(session, { id: turn.turnId }));
    } finally {
      await this.commandBus.execute(new DiscardNarrativeInfluencesCommand(session, turn.turnId));
    }
  }
}
