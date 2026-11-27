import { writeTurnContext } from '../../tool-server/turn-context-file.js';
import type { AgentRuntime, AgentToolAccess } from '#infra/ai/runtime.js';
import { buildGmLifecycleInput, buildGmTurnInput } from './gm-input.js';
import { GM_SESSION_INSTRUCTIONS } from './instructions.js';
import type { GmLifecycleContext, GmRunContext } from './types.js';

export type GmSessionDeps = {
  runtime: AgentRuntime;
  toolAccess: AgentToolAccess;
  workDir: string;
  turnContextFile: string;
};

/** The GM of one live session: free-text turns and the lifecycle narration. */
export type GmSession = {
  runTurn(input: string, context: GmRunContext): Promise<string>;
  runLifecycle(input: string, context: GmLifecycleContext): Promise<string>;
};

/**
 * Opens one agent session for the GM. Before each run it writes the turn context file, so the
 * tool events of the MCP server process carry the turn's metadata (a lifecycle run has none). An
 * empty reply fails the run.
 */
export function createGmSession(deps: GmSessionDeps): GmSession {
  const session = deps.runtime.openSession({
    instructions: GM_SESSION_INSTRUCTIONS,
    toolAccess: deps.toolAccess,
    workDir: deps.workDir
  });

  return {
    async runTurn(input, context) {
      await writeTurnContext(
        deps.turnContextFile,
        context.turnId ? { turnId: context.turnId, policyVersionId: context.policyVersionId } : null
      );

      const reply = await session.run(buildGmTurnInput(input, context));

      if (reply.trim() === '') {
        throw new Error('GM run completed without a text response');
      }

      return reply;
    },
    async runLifecycle(input, context) {
      await writeTurnContext(deps.turnContextFile, null);

      const reply = await session.run(buildGmLifecycleInput(input, context));

      if (reply.trim() === '') {
        throw new Error('GM lifecycle run completed without a text response');
      }

      return reply;
    }
  };
}
