import fs from 'node:fs/promises';
import path from 'node:path';
import type { CodexOptions, ThreadOptions, TurnOptions } from '@openai/codex-sdk';
import type * as z from 'zod';
import {
  AgentRuntime,
  type AgentSession,
  type AgentSessionSpec,
  type StructuredRequest
} from '../../agent-runtime.port';
import { parseStructuredOutput } from '../../structured-output';
import { createCodexClient } from './codex-client';
import type { CodexAiConfig } from './config';
import { toCodexOutputSchema } from './output-schema';
import { CODEX_PREAMBLE } from './preamble';

/** Creates a Codex client; tests pass a fake one. `createCodexClient` is the real one. */
export type CreateCodexClient = (
  config: CodexAiConfig,
  overrides?: Partial<CodexOptions>
) => {
  startThread(options?: Partial<ThreadOptions>): {
    run(input: string, turnOptions?: TurnOptions): Promise<{ finalResponse: string }>;
  };
};

// Codex runs with no approvals, a read-only sandbox and no network, so the session's tools are the
// only thing it can reach.
const SANDBOXED_THREAD = {
  networkAccessEnabled: false,
  sandboxMode: 'read-only',
  skipGitRepoCheck: true
} as const satisfies Partial<ThreadOptions>;

function openCodexSession(
  config: CodexAiConfig,
  createClient: CreateCodexClient,
  spec: AgentSessionSpec
): AgentSession {
  const mcpServer = spec.toolAccess.mcpStdio;

  if (!mcpServer) {
    throw new Error(
      'Codex reaches tools only through an MCP server; toolAccess.mcpStdio is required'
    );
  }

  const developerInstructions = `${CODEX_PREAMBLE}\n\n${spec.instructions}`;
  const workspaceDir = path.join(spec.workDir, 'codex');
  const client = createClient(config, {
    config: {
      developer_instructions: developerInstructions,
      mcp_servers: {
        [mcpServer.name]: { command: mcpServer.command, args: [...mcpServer.args] }
      }
    }
  });
  let thread: ReturnType<typeof client.startThread> | null = null;

  return {
    async run(input) {
      // Codex reads AGENTS.md from its working directory, so it gets the same text there.
      await fs.mkdir(workspaceDir, { recursive: true });
      await fs.writeFile(
        path.join(workspaceDir, 'AGENTS.md'),
        `${developerInstructions}\n`,
        'utf8'
      );

      thread ??= client.startThread({ ...SANDBOXED_THREAD, workingDirectory: workspaceDir });

      const result = await thread.run(input);

      return result.finalResponse;
    }
  };
}

async function generateWithCodex<S extends z.ZodType>(
  config: CodexAiConfig,
  createClient: CreateCodexClient,
  request: StructuredRequest<S>
): Promise<z.output<S>> {
  // A structured generation reads no files and writes none, so its read-only thread runs in the
  // process's own working directory rather than a workspace of its own.
  const thread = createClient(config).startThread({
    ...SANDBOXED_THREAD,
    workingDirectory: process.cwd()
  });
  const input =
    request.instructions === undefined
      ? request.input
      : `${request.instructions}\n\n${request.input}`;
  const result = await thread.run(input, { outputSchema: toCodexOutputSchema(request.output) });

  return parseStructuredOutput(result.finalResponse, request.output);
}

/**
 * The Codex SDK adapter. A session is one Codex thread, started on the first run, that reaches
 * the tools through the session's stdio MCP server; `generate` runs a fresh thread with an output
 * schema.
 */
export class CodexRuntime extends AgentRuntime {
  readonly description: { readonly provider: string; readonly model: string };

  constructor(
    private readonly config: CodexAiConfig,
    private readonly createClient: CreateCodexClient = createCodexClient
  ) {
    super();
    this.description = { provider: 'codex', model: config.model };
  }

  override openSession(spec: AgentSessionSpec): AgentSession {
    return openCodexSession(this.config, this.createClient, spec);
  }

  override generate<S extends z.ZodType>(request: StructuredRequest<S>): Promise<z.output<S>> {
    return generateWithCodex(this.config, this.createClient, request);
  }
}
