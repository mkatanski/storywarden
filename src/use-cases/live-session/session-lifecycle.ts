import { toErrorMessage } from '#shared/error-message.js';
import type { Storage } from '#composition/index.js';
import type { ToolRegistry } from '#tools/registry.js';
import type { Narration, SessionEndResult } from '../api/views.js';
import type { GmLifecycleContext } from './gm/types.js';
import type { LifecycleContextInput } from './narration-context.js';
import type { LifecycleNarrationRunner, OpeningKind } from './types.js';

export type SessionLifecycleDeps = {
  sessionId: string;
  sessions: Storage['repos']['sessions'];
  eventLog: Storage['eventLog'];
  registry: ToolRegistry;
  runLifecycleNarration: LifecycleNarrationRunner;
  buildLifecycleContext: (input: LifecycleContextInput) => GmLifecycleContext;
};

/** Narrates the session opening (or the resume briefing) without starting a normal turn. */
export async function runSessionOpening(
  deps: SessionLifecycleDeps,
  openingKind: OpeningKind
): Promise<Narration> {
  const { sessionId, sessions, eventLog, registry } = deps;
  const { runLifecycleNarration, buildLifecycleContext } = deps;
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
    const text = await runLifecycleNarration(
      prompt,
      buildLifecycleContext({
        recap: session.recap,
        lifecycleKind: 'session_opening',
        openingKind
      }),
      { registry }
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
  const { sessionId, sessions, eventLog, registry } = deps;
  const { runLifecycleNarration, buildLifecycleContext } = deps;
  const session = sessions.get(sessionId);

  if (!session) {
    throw new Error(`Missing session: ${sessionId}`);
  }

  eventLog.append(sessionId, 'session_wrap_up_started', {});

  try {
    const text = await runLifecycleNarration(
      'Close the session, summarize what changed, and apply any system-guided wrap-up through deterministic tools if needed.',
      buildLifecycleContext({
        recap: session.recap,
        lifecycleKind: 'session_wrap_up'
      }),
      { registry }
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
 * Ends the session: narrates the wrap-up, then closes the session row whether or not the wrap-up
 * succeeded. A failed wrap-up is reported as data, not thrown.
 */
export async function endSession(deps: SessionLifecycleDeps): Promise<SessionEndResult> {
  let result: SessionEndResult;

  try {
    result = { kind: 'wrapped_up', wrapUp: await runSessionWrapUp(deps) };
  } catch (error) {
    result = { kind: 'wrap_up_failed', message: toErrorMessage(error) };
  }

  deps.sessions.close(deps.sessionId);

  return result;
}
