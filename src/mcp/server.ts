import { pathToFileURL } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createSystemRuntimeSupport } from '../app/system-runtime-support.js';
import { createPersistentToolRegistry } from '../engine/persistent-tool-registry.js';
import { loadSystemModule } from '../modules/module-loader.js';
import { resolveContainedPath } from '../modules/module-root.js';

export { resolutionResultSchema } from '../tools/resolution.js';
export {
  runtimeEffectStateSchema,
  runtimeResourceStateSchema,
  runtimeStateEnvelopeSchema
} from '../tools/runtime-state.js';

type CliOptions = {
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

function parseArgs(argv: string[]): CliOptions {
  let campaignId = '';
  let dataFile = '';
  let systemsRoot = '';
  let systemId = '';
  let systemVersion = '';
  let sessionId = '';
  let turnContextFile = '';

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];

    if (argument === '--stdio') {
      continue;
    }

    const value = argv[index + 1];

    if (!value) {
      throw new Error(`Missing value for argument: ${argument}`);
    }

    switch (argument) {
      case '--data-file':
        dataFile = value;
        index += 1;
        break;
      case '--campaign-id':
        campaignId = value;
        index += 1;
        break;
      case '--systems-root':
        systemsRoot = value;
        index += 1;
        break;
      case '--system-id':
        systemId = value;
        index += 1;
        break;
      case '--system-version':
        systemVersion = value;
        index += 1;
        break;
      case '--session-id':
        sessionId = value;
        index += 1;
        break;
      case '--turn-context-file':
        turnContextFile = value;
        index += 1;
        break;
      default:
        throw new Error(`Unknown argument: ${argument}`);
    }
  }

  if (!campaignId || !dataFile || !systemsRoot || !systemId || !systemVersion || !sessionId) {
    throw new Error(
      'Expected --campaign-id, --data-file, --systems-root, --system-id, --system-version, and --session-id'
    );
  }

  return {
    campaignId,
    dataFile,
    systemsRoot,
    systemId,
    systemVersion,
    sessionId,
    ...(turnContextFile ? { turnContextFile } : {})
  };
}

export async function startMcpServer(options: CliOptions) {
  const system = loadSystemModule(
    pathToFileURL(
      resolveContainedPath(options.systemsRoot, options.systemId, options.systemVersion)
    )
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

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startMcpServer(parseArgs(process.argv.slice(2))).catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);

    console.error(message);
    process.exitCode = 1;
  });
}
