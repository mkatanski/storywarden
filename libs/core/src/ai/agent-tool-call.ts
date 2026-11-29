import type { AgentTool } from './agent-runtime.port';

/** One tool call the model asked for: the tool's output, or the reason there is none. */
export type AgentToolCallResult =
  | { readonly ok: true; readonly output: Record<string, unknown> }
  | { readonly ok: false; readonly error: string };

/**
 * Calls the session's tool `name` with the arguments the model sent, as they came. It never
 * throws: an unknown tool, arguments the tool's input schema rejects (`invoke` validates them) and
 * an error the tool throws all come back as a failed result. A runtime hands that message to the
 * model as an error tool result, so the model can correct itself and the run goes on.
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
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}
