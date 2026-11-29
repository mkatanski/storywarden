import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { SessionTools } from './session-tools';

/** A tool result as an MCP reply: the JSON as text, and the value as structured content. */
function buildReply<T extends Record<string, unknown>>(value: T) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(value) }],
    structuredContent: value
  };
}

/**
 * Serves the session's tools over stdio with the MCP SDK, in registry order and with their zod
 * schemas, and stops serving when the application context closes. Each tool's `invoke` holds the
 * call contract, so a tool answers here exactly as it does in process. A read-only tool carries
 * the `readOnlyHint` annotation, which clients may use to call it without asking the player.
 */
@Injectable()
export class StdioServer implements OnModuleDestroy {
  private readonly server = new McpServer({ name: 'codex-dm', version: '0.1.0' });

  constructor(private readonly sessionTools: SessionTools) {}

  /** Opens the session's tools, registers each of them and connects the stdio transport. */
  async serve(): Promise<void> {
    for (const tool of (await this.sessionTools.open()).tools) {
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
