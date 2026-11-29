import { createScriptedAgentRuntime } from '@storywarden/core/testing';
import { callTool, connectMcpClient, type McpServerLaunch } from './mcp-stdio';

export type ScriptedToolCall = {
  name: string;
  arguments: Record<string, unknown>;
};

/** What the model does in one GM run: the tools it calls over stdio, in order, and its final reply. */
export type ScriptedGmRun = {
  /** Text the run's input must contain, so a script that falls out of step fails loudly. */
  inputIncludes: string[];
  toolCalls: ScriptedToolCall[];
  reply: string;
};

export type ToolCallRecord = ScriptedToolCall & { result: unknown };

/**
 * A GM whose model is a script, for a live session to run on (`runtime`). Each queued run checks
 * its input, launches the built MCP server with `launch`, calls the scripted tools over stdio with
 * the real MCP SDK client, stops the server and returns the reply. An unscripted run fails.
 */
export function createScriptedStdioGm(launch: McpServerLaunch) {
  const scripted = createScriptedAgentRuntime();
  const toolCalls: ToolCallRecord[] = [];

  async function play(run: ScriptedGmRun, input: string) {
    const missing = run.inputIncludes.filter((text) => !input.includes(text));

    if (missing.length > 0) {
      throw new Error(`GM run input is missing ${JSON.stringify(missing)}:\n${input}`);
    }

    const client = await connectMcpClient(launch);

    try {
      for (const call of run.toolCalls) {
        toolCalls.push({ ...call, result: await callTool(client, call.name, call.arguments) });
      }
    } finally {
      await client.close();
    }

    return run.reply;
  }

  return {
    runtime: scripted.runtime,
    /** Queues the next runs; each GM run takes the oldest. */
    queueRuns: (...runs: ScriptedGmRun[]) => {
      for (const run of runs) {
        scripted.queueRuns(({ input }) => play(run, input));
      }
    },
    /** Every tool the script called, with the server's structured result. */
    toolCalls,
    remainingRuns: () => scripted.remainingRuns()
  };
}
