import { toErrorMessage } from '@storywarden/shared/util';
import type { AgentTool } from './agent-runtime.port';

/** The outcome of one tool call the model asked for: the tool's output, or why there is none. */
export type AgentToolCallResult =
  | { readonly ok: true; readonly output: Record<string, unknown> }
  | { readonly ok: false; readonly error: string };

/**
 * Calls the session tool `name` with the arguments the model sent. It never throws: an unknown
 * tool, input the tool rejects (`invoke` validates it) and an error the tool throws all come back
 * as `ok: false` with the message. A runtime hands that to the model as a failed tool result, so
 * the model can correct the call instead of the whole run failing.
 */
export async function callAgentTool(
  tools: readonly AgentTool[],
  name: string,
  rawInput: unknown
): Promise<AgentToolCallResult> {
  const tool = tools.find((candidate) => candidate.name === name);

  if (!tool) {
    return { ok: false, error: `Unknown tool: ${name}` };
  }

  try {
    return { ok: true, output: await tool.invoke(rawInput) };
  } catch (error) {
    return { ok: false, error: toErrorMessage(error) };
  }
}
