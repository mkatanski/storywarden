import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { HOST_SERVER_INSTRUCTIONS, HostToolRegistries } from '@storywarden/play';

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
 * Serves the tools of the stdio client's connection with the MCP SDK, in registry order and with
 * their zod schemas, and stops serving when the application context closes. Stdio carries one
 * client, so the process serves one connection: the registry `HostToolRegistries.connect()` returns
 * holds what that connection plays, its campaign and its open session, and the server holds the
 * registry for as long as it serves. Each tool's `invoke` holds the call contract, so a tool answers
 * here exactly as it does in process. A read-only tool carries the `readOnlyHint` annotation, which
 * clients may use to call it without asking the player. The server's `instructions` copy the GM
 * protocol that `open_session` returns, for the clients that read them.
 */
@Injectable()
export class StdioServer implements OnModuleDestroy {
  private readonly server = new McpServer(
    { name: 'codex-dm', version: '0.1.0' },
    { instructions: HOST_SERVER_INSTRUCTIONS }
  );

  constructor(private readonly hostToolRegistries: HostToolRegistries) {}

  /** Registers every tool of a new connection and connects the stdio transport. */
  async serve(): Promise<void> {
    for (const tool of this.hostToolRegistries.connect().tools) {
      this.server.registerTool(
        tool.name,
        {
          description: tool.description,
          inputSchema: tool.input,
          outputSchema: tool.output,
          ...(tool.readOnly ? { annotations: { readOnlyHint: true } } : {})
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
