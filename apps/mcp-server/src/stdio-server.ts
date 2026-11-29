import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { HostToolRegistries } from '@storywarden/play';

/** A tool result as an MCP reply: the JSON as text, and the value as structured content. */
function buildReply<T extends Record<string, unknown>>(value: T) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(value) }],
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
 * clients may use to call it without asking the player.
 */
@Injectable()
export class StdioServer implements OnModuleDestroy {
  private readonly server = new McpServer({ name: 'codex-dm', version: '0.1.0' });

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
        async (args) => buildReply(await tool.invoke(args))
      );
    }

    await this.server.connect(new StdioServerTransport());
  }

  /** Root module providers close first, so no call reaches the database after it closed. */
  async onModuleDestroy(): Promise<void> {
    await this.server.close();
  }
}
