import type { AgentRuntime, AgentToolAccess } from '@storywarden/core/ai';
import type { GmBrief } from './gm-brief';
import { renderGmInput } from './gm-input';
import { GM_SESSION_INSTRUCTIONS } from './instructions';

/** The internal GM of one live session: it narrates turns and the lifecycle from their briefs. */
export type GmSession = {
  runTurn(brief: GmBrief): Promise<string>;
  runLifecycle(brief: GmBrief): Promise<string>;
};

/**
 * Opens one agent session for the GM, with the session's tools in process. Their events carry the
 * live session's turn in progress, which the session value reads at each call, so a run needs no
 * turn of its own. An empty reply fails the run.
 */
export function createGmSession(runtime: AgentRuntime, toolAccess: AgentToolAccess): GmSession {
  const session = runtime.openSession({ instructions: GM_SESSION_INSTRUCTIONS, toolAccess });

  return {
    async runTurn(brief) {
      const reply = await session.run(renderGmInput(brief));

      if (reply.trim() === '') {
        throw new Error('GM run completed without a text response');
      }

      return reply;
    },
    async runLifecycle(brief) {
      const reply = await session.run(renderGmInput(brief));

      if (reply.trim() === '') {
        throw new Error('GM lifecycle run completed without a text response');
      }

      return reply;
    }
  };
}
