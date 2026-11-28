import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  openSessionToolRegistry,
  type McpServerProcessOptions,
  type SessionTools
} from '@storywarden/play';

export type McpServerOptions = McpServerProcessOptions;

function buildReply<T extends Record<string, unknown>>(value: T) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(value) }],
    structuredContent: value
  };
}

/**
 * Serves the tools of one session on stdio. Returns them, so the process can close their
 * application context when it stops serving; when the server fails to start, they are closed
 * before the error is rethrown.
 */
export async function startMcpServer(options: McpServerOptions): Promise<SessionTools> {
  const tools = await openSessionToolRegistry(options);

  try {
    const server = new McpServer({
      name: 'codex-dm',
      version: '0.1.0'
    });

    for (const tool of tools.registry.tools) {
      server.registerTool(
        tool.name,
        { description: tool.description, inputSchema: tool.input, outputSchema: tool.output },
        async (args) => buildReply(await tool.invoke(args))
      );
    }

    await server.connect(new StdioServerTransport());
  } catch (error) {
    await tools.close();
    throw error;
  }

  console.error('codex-dm MCP server running on stdio');

  return tools;
}
