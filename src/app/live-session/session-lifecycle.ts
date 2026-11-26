import { toErrorMessage } from '../../core/error-message.js';
import type { GmLifecycleContext } from '../../gm/types.js';
import type { Storage } from '../../runtime/index.js';
import type { ToolRegistry } from '../../tools/registry.js';
import type { LifecycleContextInput } from './narration-context.js';
import type { LifecycleNarrationRunner, OpeningKind, SessionInputResult } from './types.js';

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
): Promise<SessionInputResult> {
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
    const output = await runLifecycleNarration(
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
      text: output
    });
    eventLog.append(sessionId, 'session_opening_completed', {
      openingKind,
      text: output
    });

    return { output };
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
export async function runSessionWrapUp(deps: SessionLifecycleDeps): Promise<SessionInputResult> {
  const { sessionId, sessions, eventLog, registry } = deps;
  const { runLifecycleNarration, buildLifecycleContext } = deps;
  const session = sessions.get(sessionId);

  if (!session) {
    throw new Error(`Missing session: ${sessionId}`);
  }

  eventLog.append(sessionId, 'session_wrap_up_started', {});

  try {
    const output = await runLifecycleNarration(
      'Close the session, summarize what changed, and apply any system-guided wrap-up through deterministic tools if needed.',
      buildLifecycleContext({
        recap: session.recap,
        lifecycleKind: 'session_wrap_up'
      }),
      { registry }
    );

    eventLog.append(sessionId, 'session_wrap_up_completed', {
      text: output
    });

    return { output };
  } catch (error) {
    const message = toErrorMessage(error);

    eventLog.append(sessionId, 'session_wrap_up_failed', {
      message
    });

    throw error;
  }
}
