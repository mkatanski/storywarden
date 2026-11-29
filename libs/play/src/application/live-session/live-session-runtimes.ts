import { Injectable } from '@nestjs/common';
import type { SessionContext, TurnMetadata } from '@storywarden/shared/domain';
import type { ActiveTurn } from '../../domain/active-turn';
import type { GmSession } from './gm/gm-session';

/**
 * The part of a live session that lives in memory only: its internal GM, one agent session for all
 * its turns and narration, or none when an external GM drives the session; the turn in progress,
 * which the session's `turn`, and every event it logs, reads; and the queue of its turn changes.
 */
type LiveSessionRuntime = {
  readonly gm: GmSession | null;
  activeTurn: ActiveTurn | undefined;
  /** Settles when the last queued turn change of the session has settled. */
  turnChanges: Promise<void>;
};

/**
 * The runtime of every live session open in the application context, keyed by the session value
 * the session was opened with, which every command of the live session carries. Each live session
 * has a session value of its own, so two handles of one session keep their own GM and turn, and a
 * runtime goes when no handle holds its session value any more.
 */
@Injectable()
export class LiveSessionRuntimes {
  private readonly runtimes = new WeakMap<SessionContext, LiveSessionRuntime>();

  /**
   * Keeps the runtime of the live session that `session` opened, with no turn in progress: `gm` is
   * its internal GM, or `null` when an external GM drives it.
   */
  register(session: SessionContext, gm: GmSession | null): void {
    this.runtimes.set(session, { gm, activeTurn: undefined, turnChanges: Promise.resolve() });
  }

  /** The internal GM of the live session `session` opened; fails for an unknown session value. */
  gmOf(session: SessionContext): GmSession {
    const { gm } = this.runtimeOf(session);

    if (!gm) {
      throw new Error(`Session ${session.sessionId} has no internal GM: an external GM drives it`);
    }

    return gm;
  }

  /**
   * The metadata of the turn in progress in the live session `session` opened, which its `turn`
   * reads; none while no turn is in progress, and none before its runtime is registered.
   */
  turnOf(session: SessionContext): TurnMetadata | undefined {
    return this.runtimes.get(session)?.activeTurn?.turn;
  }

  /** Makes `turn` the turn in progress of the live session `session` opened; `undefined` ends it. */
  setActiveTurn(session: SessionContext, turn: ActiveTurn | undefined): void {
    this.runtimeOf(session).activeTurn = turn;
  }

  /**
   * Runs `change` with the turn in progress once every change queued before it on the live session
   * has settled, so the changes of one session's turn never interleave across their awaits. A
   * change that fails does not hold up the next one.
   */
  changeTurn<T>(
    session: SessionContext,
    change: (active: ActiveTurn | undefined) => Promise<T>
  ): Promise<T> {
    const runtime = this.runtimeOf(session);
    const result = runtime.turnChanges.then(() => change(runtime.activeTurn));

    runtime.turnChanges = result.then(
      () => undefined,
      () => undefined
    );

    return result;
  }

  private runtimeOf(session: SessionContext): LiveSessionRuntime {
    const runtime = this.runtimes.get(session);

    if (!runtime) {
      throw new Error(`No live session is open for session ${session.sessionId}`);
    }

    return runtime;
  }
}
