import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createSystemRuntimeSupport } from '#composition/system-runtime-support.js';
import { createPersistentToolRegistry } from '#composition/persistent-tool-registry.js';
import { loadPinnedSystemModule } from '#system-modules/module-loader.js';

export { resolutionResultSchema } from '#tools/resolution.js';
export {
  runtimeEffectStateSchema,
  runtimeResourceStateSchema,
  runtimeStateEnvelopeSchema
} from '#tools/runtime-state.js';

export type McpServerOptions = {
  campaignId: string;
  dataFile: string;
  systemsRoot: string;
  systemId: string;
  systemVersion: string;
  sessionId: string;
  turnContextFile?: string;
};

function buildReply<T extends Record<string, unknown>>(value: T) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(value) }],
    structuredContent: value
  };
}

export async function startMcpServer(options: McpServerOptions) {
  const system = loadPinnedSystemModule(
    options.systemsRoot,
    options.systemId,
    options.systemVersion
  );
  const registry = createPersistentToolRegistry({
    ...options,
    ...createSystemRuntimeSupport(system)
  });
  const server = new McpServer({
    name: 'codex-dm',
    version: '0.1.0'
  });

  for (const tool of registry.tools) {
    server.registerTool(
      tool.name,
      { description: tool.description, inputSchema: tool.input, outputSchema: tool.output },
      async (args) => buildReply(await tool.invoke(args))
    );
  }

  await server.connect(new StdioServerTransport());
  console.error('codex-dm MCP server running on stdio');
}
