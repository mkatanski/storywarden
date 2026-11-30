import { Injectable } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { CompleteTurnCommand } from '@storywarden/audit';
import { GetSessionQuery } from '@storywarden/campaigns';
import type { RegisteredTool } from '@storywarden/core/mcp';
import { DiscardNarrativeInfluencesCommand } from '@storywarden/narrative';
import type { SessionContext } from '@storywarden/shared/domain';
import type { ImplicitTurn } from '../../domain/active-turn';
import type { LifecycleStep, LifecycleStepOf } from '../../domain/lifecycle-step';
import {
  assertSessionOpen,
  implicitTurnToEnd,
  stepToEnd,
  type SessionProgress
} from '../../domain/session-progress';
import { OpenImplicitTurnCommand } from '../commands/open-implicit-turn.command';
import { LiveSessionRuntimes } from './live-session-runtimes';

/**
 * The changes of what a live session has in progress, its turn and the begun step of its opening
 * or wrap-up, which play's turn and lifecycle commands and the GM's tool calls make. Each runs as
 * one turn change of the session's runtime, after the changes queued before it, so no two
 * interleave across their awaits: a turn never ends while a tool call still writes into it, and two
 * calls at once open one implicit turn, never two.
 */
@Injectable()
export class TurnChanges {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly runtimes: LiveSessionRuntimes
  ) {}

  /** Runs `change` with what is in progress once the session's earlier turn changes settled. */
  run<T>(session: SessionContext, change: (progress: SessionProgress) => Promise<T>): Promise<T> {
    return this.runtimes.changeTurn(session, change);
  }

  /**
   * Runs `begin`, which begins a turn or a step of the opening or wrap-up: a begun turn or a begun
   * step refuses it, and an implicit turn in progress ends first.
   */
  beginning<T>(session: SessionContext, begin: () => Promise<T>): Promise<T> {
    return this.run(session, async (progress) => {
      await this.endImplicitTurn(session, implicitTurnToEnd(progress));

      return await begin();
    });
  }

  /**
   * Runs `end`, which records or fails the begun step of `kind`, with that step: a begun turn
   * refuses it, and so does a session that did not begin that step. An implicit turn in progress,
   * which the GM's tool calls during the step opened, ends first.
   */
  endingStep<K extends LifecycleStep['kind'], T>(
    session: SessionContext,
    kind: K,
    end: (step: LifecycleStepOf<K>) => Promise<T>
  ): Promise<T> {
    return this.run(session, async (progress) => {
      const { step, implicitTurn } = stepToEnd(progress, kind);

      await this.endImplicitTurn(session, implicitTurn);

      return await end(step);
    });
  }

  /**
   * Runs `call`, a call of `tool` by the session's GM, internal or external, on the live session's
   * value, as one turn change. With no turn in progress, as in the opening and the wrap-up, a tool
   * that writes opens an implicit turn first, and a read-only one runs in no turn
   * (`runWithoutImplicitTurn`), since it changes nothing a turn would hold. The call runs after the
   * changes queued before it, in the turn in progress if there is one, which nothing can end until
   * the call settled. Nothing the call runs may queue a turn change of the same session, or both
   * wait forever: play's turn and lifecycle commands are never such calls.
   */
  runToolCall<T>(
    session: SessionContext,
    tool: Pick<RegisteredTool, 'name' | 'readOnly'>,
    call: () => Promise<T>
  ): Promise<T> {
    if (tool.readOnly) {
      return this.runWithoutImplicitTurn(session, call);
    }

    return this.run(session, async ({ turn }) => {
      if (!turn) {
        await this.commandBus.execute(new OpenImplicitTurnCommand(session, tool.name));
      }

      return await call();
    });
  }

  /**
   * Runs `call` on the live session's value as one turn change that never opens an implicit turn:
   * after the changes queued before it, in the turn in progress if there is one, and outside a turn
   * in none. With no turn to refuse it, it checks itself that the session is still open: nothing
   * plays in a session after it ends. It is for a call that holds nothing a turn would hold: a
   * read-only tool's, or a change the engine logs in no turn by design, such as the owner's policy
   * change, which campaigns records between turns. A change whose entries take the turn in progress
   * runs through `runToolCall` as a tool that writes instead. Nothing `call` runs may queue a turn
   * change of the same session.
   */
  runWithoutImplicitTurn<T>(session: SessionContext, call: () => Promise<T>): Promise<T> {
    return this.run(session, async ({ turn }) => {
      if (!turn) {
        const { sessionId } = session;
        const { status } = await this.queryBus.execute(new GetSessionQuery(sessionId));

        assertSessionOpen(status, sessionId);
      }

      return await call();
    });
  }

  /**
   * Ends an implicit turn: it stops being the session's turn, completes with neither input nor
   * response, and the influences it left pending go, as for any turn that ends without a response.
   */
  private async endImplicitTurn(
    session: SessionContext,
    implicitTurn: ImplicitTurn | undefined
  ): Promise<void> {
    if (!implicitTurn) {
      return;
    }

    const id = implicitTurn.turn.turnId;

    this.runtimes.setActiveTurn(session, undefined);

    try {
      await this.commandBus.execute(new CompleteTurnCommand(session, { id }));
    } finally {
      await this.commandBus.execute(new DiscardNarrativeInfluencesCommand(session, id));
    }
  }
}
