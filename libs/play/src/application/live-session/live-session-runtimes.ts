import { Injectable } from '@nestjs/common';
import type { SessionContext, TurnMetadata } from '@storywarden/shared/domain';
import type { ActiveTurn } from '../../domain/active-turn';
import type { LifecycleStep } from '../../domain/lifecycle-step';
import type { SessionProgress } from '../../domain/session-progress';
import type { GmSession } from './gm/gm-session';

/**
 * The part of a live session that lives in memory only: its internal GM, one agent session for all
 * its turns and narration, or none when an external GM drives the session; its turn in progress,
 * which the session's `turn`, and every event it logs, reads; the step of its opening or wrap-up
 * that the GM began; and the queue of its turn changes.
 */
type LiveSessionRuntime = {
  readonly gm: GmSession | null;
  activeTurn: ActiveTurn | undefined;
  step: LifecycleStep | undefined;
  /** Settles when the last queued turn change of the session has settled. */
  turnChanges: Promise<void>;
};

/**
 * The runtime of every live session open in the application context, keyed by the session value
 * the session was opened with, which every command of the live session carries. Each live session
 * has a session value of its own, so two handles of one session keep their own GM and turn, and a
 * runtime goes when no handle holds its session value any more. It also remembers, by session id,
 * which sessions have closed what earlier processes left in progress.
 */
@Injectable()
export class LiveSessionRuntimes {
  private readonly runtimes = new WeakMap<SessionContext, LiveSessionRuntime>();
  /** The run that closed, or is closing, what earlier processes left in each session's progress. */
  private readonly abandonedProgressClosings = new Map<string, Promise<void>>();

  /**
   * Keeps the runtime of the live session that `session` opened, with nothing in progress: `gm` is
   * its internal GM, or `null` when an external GM drives it.
   */
  register(session: SessionContext, gm: GmSession | null): void {
    this.runtimes.set(session, {
      gm,
      activeTurn: undefined,
      step: undefined,
      turnChanges: Promise.resolve()
    });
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

  /** Makes `step` the begun step of the live session `session` opened; `undefined` ends it. */
  setLifecycleStep(session: SessionContext, step: LifecycleStep | undefined): void {
    this.runtimeOf(session).step = step;
  }

  /**
   * Runs `change` with what is in progress once every change queued before it on the live session
   * has settled, so the changes of one session never interleave across their awaits. A change that
   * fails does not hold up the next one. An unknown session value rejects, as every bus call does.
   */
  async changeTurn<T>(
    session: SessionContext,
    change: (progress: SessionProgress) => Promise<T>
  ): Promise<T> {
    const runtime = this.runtimeOf(session);
    const result = runtime.turnChanges.then(() =>
      change({ turn: runtime.activeTurn, step: runtime.step })
    );

    runtime.turnChanges = result.then(
      () => undefined,
      () => undefined
    );

    return await result;
  }

  /**
   * Runs `close`, which closes what earlier processes left in progress in the session `sessionId`,
   * when the first live session of it opens in the application context, and hands every later open
   * of it that run to wait for. Only a live session begins a turn or a step, so when the first one
   * opens, whatever the session has in progress was left by another process; a later open closes
   * nothing, so it never ends what a live session of this context has in progress. A run that
   * fails is forgotten, so the next open runs `close` again.
   */
  closeAbandonedProgressOnce(sessionId: string, close: () => Promise<void>): Promise<void> {
    const running = this.abandonedProgressClosings.get(sessionId);

    if (running) {
      return running;
    }

    const closing = close().catch((error: unknown) => {
      this.abandonedProgressClosings.delete(sessionId);
      throw error;
    });

    this.abandonedProgressClosings.set(sessionId, closing);

    return closing;
  }

  private runtimeOf(session: SessionContext): LiveSessionRuntime {
    const runtime = this.runtimes.get(session);

    if (!runtime) {
      throw new Error(`No live session is open for session ${session.sessionId}`);
    }

    return runtime;
  }
}
