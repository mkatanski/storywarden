import { Injectable } from '@nestjs/common';
import type { SessionContext, TurnMetadata } from '@storywarden/shared/domain';
import type { GmSession } from './gm/gm-session';

/**
 * The part of a live session that lives in memory only: its GM, one agent session for all its
 * turns and narration, and the GM turn in progress, which the session's `turn`, and every event
 * it logs, reads.
 */
type LiveSessionRuntime = {
  readonly gm: GmSession;
  activeTurn: TurnMetadata | null;
};

/**
 * The runtime of every live session open in the application context, keyed by the session value
 * the session was opened with, which every command of the live session carries. Each live session
 * has a session value of its own, so two handles of one session keep their own GM, and a runtime
 * goes when no handle holds its session value any more.
 */
@Injectable()
export class LiveSessionRuntimes {
  private readonly runtimes = new WeakMap<SessionContext, LiveSessionRuntime>();

  /** Keeps `gm` as the GM of the live session that `session` opened, with no turn in progress. */
  register(session: SessionContext, gm: GmSession): void {
    this.runtimes.set(session, { gm, activeTurn: null });
  }

  /** The GM of the live session `session` opened; a session value no live session opened fails. */
  gmOf(session: SessionContext): GmSession {
    return this.runtimeOf(session).gm;
  }

  /** Makes `turn` the GM turn in progress of the live session `session` opened. */
  beginTurn(session: SessionContext, turn: TurnMetadata): void {
    this.runtimeOf(session).activeTurn = turn;
  }

  /** Ends the GM turn in progress of the live session `session` opened, if one runs. */
  endTurn(session: SessionContext): void {
    this.runtimeOf(session).activeTurn = null;
  }

  /**
   * The GM turn in progress in the live session `session` opened; none while no turn runs, and none
   * before its runtime is registered.
   */
  activeTurnOf(session: SessionContext): TurnMetadata | undefined {
    return this.runtimes.get(session)?.activeTurn ?? undefined;
  }

  private runtimeOf(session: SessionContext): LiveSessionRuntime {
    const runtime = this.runtimes.get(session);

    if (!runtime) {
      throw new Error(`No live session is open for session ${session.sessionId}`);
    }

    return runtime;
  }
}
