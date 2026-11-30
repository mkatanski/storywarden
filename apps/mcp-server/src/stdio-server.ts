import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import type { ToolAnnotations } from '@modelcontextprotocol/sdk/types.js';
import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import type { ToolContract } from '@storywarden/core/mcp';
import { HOST_SERVER_INSTRUCTIONS, HostToolRegistries } from '@storywarden/play';
import { version } from '../package.json';

/**
 * A tool result as an MCP reply: the JSON as text, and the value as structured content. The text of
 * a result hidden from the players, such as a hidden roll's, is marked for the model only; a client
 * may keep it from the player, and the GM's instructions say not to reveal it either way.
 */
function buildReply<T extends Record<string, unknown>>(value: T, hidden: boolean) {
  return {
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(value),
        ...(hidden ? { annotations: { audience: ['assistant' as const] } } : {})
      }
    ],
    structuredContent: value
  };
}

/**
 * The MCP annotations of a tool: `readOnlyHint` for one that changes nothing, which clients may
 * call without asking the player, and an explicit `destructiveHint` for one whose write the player
 * should approve. Any other tool that writes carries none, so MCP's defaults stand, and MCP's
 * default for `destructiveHint` is true: the explicit hint marks the destructive tools for clients
 * that act only on an explicit flag.
 */
function annotationsOf(tool: ToolContract): ToolAnnotations | undefined {
  if (tool.readOnly) {
    return { readOnlyHint: true };
  }

  return tool.destructive ? { destructiveHint: true } : undefined;
}

/**
 * Serves the tools of the stdio client's connection with the MCP SDK, in registry order and with
 * their zod schemas, and stops serving when the application context closes. Stdio carries one
 * client, so the process serves one connection: the registry `HostToolRegistries.connect()` returns
 * holds what that connection plays, its campaign and its open session, and the server holds the
 * registry for as long as it serves. Each tool's `invoke` holds the call contract, so a tool answers
 * here exactly as it does in process. A read-only tool carries the `readOnlyHint` annotation and a
 * destructive one `destructiveHint` (`annotationsOf`). The server's `instructions` copy the GM
 * protocol that `open_session` returns, for the clients that read them.
 */
@Injectable()
export class StdioServer implements OnModuleDestroy {
  // The version comes from the server's `package.json`, which the bundle inlines, as the Claude
  // Desktop extension's manifest does, so a client sees the version of the extension it installed.
  private readonly server = new McpServer(
    { name: 'storywarden', version },
    { instructions: HOST_SERVER_INSTRUCTIONS }
  );

  constructor(private readonly hostToolRegistries: HostToolRegistries) {}

  /** Registers every tool of a new connection and connects the stdio transport. */
  async serve(): Promise<void> {
    for (const tool of this.hostToolRegistries.connect().tools) {
      const annotations = annotationsOf(tool);

      this.server.registerTool(
        tool.name,
        {
          description: tool.description,
          inputSchema: tool.input,
          outputSchema: tool.output,
          ...(annotations ? { annotations } : {})
        },
        async (args) => {
          const result = await tool.invoke(args);

          return buildReply(result, tool.hidesResult(result));
        }
      );
    }

    await this.server.connect(new StdioServerTransport());
  }

  /** Root module providers close first, so no call reaches the database after it closed. */
  async onModuleDestroy(): Promise<void> {
    await this.server.close();
  }
}
