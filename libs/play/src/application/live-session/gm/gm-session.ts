import type { AgentRuntime, AgentToolAccess } from '@storywarden/core/ai';
import type { TurnMetadata } from '@storywarden/shared/domain';
import type { TurnContextFiles } from '../../ports/turn-context-files.port';
import type { GmBrief } from './gm-brief';
import { renderGmInput } from './gm-input';
import { GM_SESSION_INSTRUCTIONS } from './instructions';

export type GmSessionDeps = {
  runtime: AgentRuntime;
  toolAccess: AgentToolAccess;
  turnContextFiles: TurnContextFiles;
  workDir: string;
  turnContextFile: string;
};

/** The internal GM of one live session: it narrates turns and the lifecycle from their briefs. */
export type GmSession = {
  runTurn(brief: GmBrief, turn: TurnMetadata): Promise<string>;
  runLifecycle(brief: GmBrief): Promise<string>;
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
    async runTurn(brief, { turnId, policyVersionId }) {
      await deps.turnContextFiles.write(deps.turnContextFile, { turnId, policyVersionId });

      const reply = await session.run(renderGmInput(brief));

      if (reply.trim() === '') {
        throw new Error('GM run completed without a text response');
      }

      return reply;
    },
    async runLifecycle(brief) {
      await deps.turnContextFiles.write(deps.turnContextFile, null);

      const reply = await session.run(renderGmInput(brief));

      if (reply.trim() === '') {
        throw new Error('GM lifecycle run completed without a text response');
      }

      return reply;
    }
  };
}
