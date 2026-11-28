import { Injectable } from '@nestjs/common';
import type { PlayMode } from '@storywarden/campaigns';
import type { SessionContext, TurnMetadata } from '@storywarden/shared/domain';
import type { GmSession } from './gm/gm-session';

/**
 * The part of a live session that lives in memory only: its GM, one agent session for all its
 * turns and narration, the campaign's play mode, and the GM turn in progress.
 */
export type LiveSessionRuntime = {
  readonly gm: GmSession;
  readonly playMode: PlayMode;
  /** Set while a GM turn runs, so the session's `turn`, and every event it logs, is that turn. */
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

  /** Keeps `runtime` for the live session that `session` opened. */
  register(session: SessionContext, runtime: LiveSessionRuntime): void {
    this.runtimes.set(session, runtime);
  }

  /**
   * The GM turn in progress in the live session `session` opened; none while no turn runs, and none
   * before its runtime is registered.
   */
  activeTurnOf(session: SessionContext): TurnMetadata | undefined {
    return this.runtimes.get(session)?.activeTurn ?? undefined;
  }

  /** The runtime of the live session `session` opened; a session value no live session opened fails. */
  of(session: SessionContext): LiveSessionRuntime {
    const runtime = this.runtimes.get(session);

    if (!runtime) {
      throw new Error(`No live session is open for session ${session.sessionId}`);
    }

    return runtime;
  }
}
