import { toErrorMessage } from '@storywarden/shared/util';
import type { EventLogRepository } from '@storywarden/audit';
import type { SessionRepository } from '@storywarden/campaigns';
import type { Narration, SessionEndResult } from '../api/views.types';
import type { GmSession } from './gm/gm-session';
import type { GmLifecycleContext } from './gm/gm.types';
import type { LifecycleContextInput } from './narration-context';
import type { OpeningKind } from './live-session.types';

export type SessionLifecycleDeps = {
  sessionId: string;
  sessions: SessionRepository;
  eventLog: EventLogRepository;
  gm: GmSession;
  buildLifecycleContext: (input: LifecycleContextInput) => Promise<GmLifecycleContext>;
  /** Ends the session in the campaigns context, which closes it if it is open. */
  closeSession: () => Promise<void>;
};

/** Narrates the session opening (or the resume briefing) without starting a normal turn. */
export async function runSessionOpening(
  deps: SessionLifecycleDeps,
  openingKind: OpeningKind
): Promise<Narration> {
  const { sessionId, sessions, eventLog, gm, buildLifecycleContext } = deps;
  const session = sessions.get(sessionId);

  if (!session) {
    throw new Error(`Missing session: ${sessionId}`);
  }

  eventLog.append(sessionId, 'session_opening_started', { openingKind });

  try {
    const prompt = [
      openingKind === 'resume'
        ? 'Reconnect to the already-open session and brief the player before their next move.'
        : 'Open the next session of the campaign and set the immediate situation.'
    ].join('\n');
    const text = await gm.runLifecycle(
      prompt,
      await buildLifecycleContext({
        recap: session.recap,
        lifecycleKind: 'session_opening',
        openingKind
      })
    );

    eventLog.append(sessionId, 'session_briefing_generated', {
      openingKind,
      text
    });
    eventLog.append(sessionId, 'session_opening_completed', {
      openingKind,
      text
    });

    return { text };
  } catch (error) {
    const message = toErrorMessage(error);

    eventLog.append(sessionId, 'session_opening_failed', {
      openingKind,
      message
    });

    throw error;
  }
}

/** Narrates the session wrap-up without starting a normal turn. */
async function runSessionWrapUp(deps: SessionLifecycleDeps): Promise<Narration> {
  const { sessionId, sessions, eventLog, gm, buildLifecycleContext } = deps;
  const session = sessions.get(sessionId);

  if (!session) {
    throw new Error(`Missing session: ${sessionId}`);
  }

  eventLog.append(sessionId, 'session_wrap_up_started', {});

  try {
    const text = await gm.runLifecycle(
      'Close the session, summarize what changed, and apply any system-guided wrap-up through deterministic tools if needed.',
      await buildLifecycleContext({
        recap: session.recap,
        lifecycleKind: 'session_wrap_up'
      })
    );

    eventLog.append(sessionId, 'session_wrap_up_completed', {
      text
    });

    return { text };
  } catch (error) {
    const message = toErrorMessage(error);

    eventLog.append(sessionId, 'session_wrap_up_failed', {
      message
    });

    throw error;
  }
}

/**
 * Ends the session: narrates the wrap-up, then closes the session whether or not the wrap-up
 * succeeded. A failed wrap-up is reported as data, not thrown. A session that is closed already,
 * because another handle ended it, ends once: nothing is narrated or written.
 */
export async function endSession(deps: SessionLifecycleDeps): Promise<SessionEndResult> {
  if (deps.sessions.get(deps.sessionId)?.status === 'closed') {
    return { kind: 'already_ended' };
  }

  let result: SessionEndResult;

  try {
    result = { kind: 'wrapped_up', wrapUp: await runSessionWrapUp(deps) };
  } catch (error) {
    result = { kind: 'wrap_up_failed', message: toErrorMessage(error) };
  }

  await deps.closeSession();

  return result;
}
