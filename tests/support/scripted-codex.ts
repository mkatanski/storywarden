import { callTool, connectMcpClient, parseMcpLaunchConfig } from './mcp-stdio.js';
import type { createCodexGmRuntime } from '#gm/adapters/codex/codex-gm.js';

/** The Codex SDK client factory that `createCodexGmRuntime` takes as its seam. */
export type CreateCodexClient = NonNullable<Parameters<typeof createCodexGmRuntime>[2]>;

export type ScriptedToolCall = {
  name: string;
  arguments: Record<string, unknown>;
};

/** What the model does in one Codex run: the MCP tools it calls, in order, and its final reply. */
export type ScriptedGmRun = {
  /** Text the run's prompt must contain, so a script that falls out of step fails loudly. */
  promptIncludes: string[];
  toolCalls: ScriptedToolCall[];
  reply: string;
};

export type ToolCallRecord = ScriptedToolCall & { result: unknown };

/**
 * Stands in for the Codex SDK client and replays queued runs instead of calling a model. Like
 * `codex exec`, each run launches the MCP server from the launch config that the GM runtime passed
 * to the client, calls the scripted tools over stdio, stops the server and returns the reply.
 */
export function createScriptedCodexClient() {
  const pendingRuns: ScriptedGmRun[] = [];
  const prompts: string[] = [];
  const toolCalls: ToolCallRecord[] = [];

  async function replay(launch: ReturnType<typeof parseMcpLaunchConfig>, prompt: string) {
    prompts.push(prompt);

    const run = pendingRuns.shift();

    if (!run) {
      throw new Error(`Unscripted Codex run for prompt:\n${prompt}`);
    }

    const missing = run.promptIncludes.filter((text) => !prompt.includes(text));

    if (missing.length > 0) {
      throw new Error(`Codex run prompt is missing ${JSON.stringify(missing)}:\n${prompt}`);
    }

    const client = await connectMcpClient(launch);

    try {
      for (const call of run.toolCalls) {
        toolCalls.push({ ...call, result: await callTool(client, call.name, call.arguments) });
      }
    } finally {
      await client.close();
    }

    return { finalResponse: run.reply };
  }

  const createClient: CreateCodexClient = (_config, overrides) => {
    const launch = parseMcpLaunchConfig(overrides?.config);

    return {
      startThread: () => ({ run: (prompt: string) => replay(launch, prompt) })
    };
  };

  return {
    createClient,
    /** Queues the next runs; each Codex run takes the oldest. */
    queueRuns: (...runs: ScriptedGmRun[]) => {
      pendingRuns.push(...runs);
    },
    /** Every prompt the GM runtime sent, in order. */
    prompts,
    /** Every tool the script called, with the server's structured result. */
    toolCalls,
    remainingRuns: () => pendingRuns.length
  };
}
