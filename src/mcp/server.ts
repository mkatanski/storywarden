import { pathToFileURL } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import * as z from 'zod/v4';
import { createPersistentToolRegistry } from '../engine/persistent-tool-registry.js';

type CliOptions = {
  dataFile: string;
  systemsRoot: string;
  systemId: string;
  systemVersion: string;
  sessionId: string;
};

const ruleHitSchema = z.object({
  packId: z.string(),
  sectionId: z.string(),
  title: z.string(),
  text: z.string()
});

const sceneStateSchema = z.object({
  locationId: z.string().min(1),
  title: z.string().min(1),
  summary: z.string(),
  activeNpcIds: z.array(z.string()),
  openThreads: z.array(z.string()),
  round: z.number().int().min(0)
});

const scenePatchSchema = {
  locationId: z.string().min(1).optional(),
  title: z.string().min(1).optional(),
  summary: z.string().optional(),
  activeNpcIds: z.array(z.string()).optional(),
  openThreads: z.array(z.string()).optional(),
  round: z.number().int().min(0).optional()
} as const;

function buildReply<T extends Record<string, unknown>>(value: T) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(value) }],
    structuredContent: value
  };
}

function parseArgs(argv: string[]): CliOptions {
  let dataFile = '';
  let systemsRoot = '';
  let systemId = '';
  let systemVersion = '';
  let sessionId = '';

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
      default:
        throw new Error(`Unknown argument: ${argument}`);
    }
  }

  if (!dataFile || !systemsRoot || !systemId || !systemVersion || !sessionId) {
    throw new Error(
      'Expected --data-file, --systems-root, --system-id, --system-version, and --session-id'
    );
  }

  return {
    dataFile,
    systemsRoot,
    systemId,
    systemVersion,
    sessionId
  };
}

export async function startMcpServer(options: CliOptions) {
  const registry = createPersistentToolRegistry(options);
  const server = new McpServer({
    name: 'codex-dm',
    version: '0.1.0'
  });

  server.registerTool(
    'roll_dice',
    {
      description: 'Roll deterministic dice using a provided seed.',
      inputSchema: {
        notation: z.string(),
        seed: z.number().int()
      },
      outputSchema: {
        notation: z.string(),
        rolls: z.array(z.number().int()),
        modifier: z.number().int(),
        total: z.number().int()
      }
    },
    async ({ notation, seed }) =>
      buildReply(
        (await registry.execute('roll_dice', {
          notation,
          seed
        })) as {
          notation: string;
          rolls: number[];
          modifier: number;
          total: number;
        }
      )
  );

  server.registerTool(
    'lookup_rules',
    {
      description: 'Look up exact local rules entries.',
      inputSchema: {
        query: z.string().min(1)
      },
      outputSchema: {
        hits: z.array(ruleHitSchema)
      }
    },
    async ({ query }) =>
      buildReply({
        hits: (await registry.execute('lookup_rules', { query })) as z.infer<
          typeof ruleHitSchema
        >[]
      })
  );

  server.registerTool(
    'get_scene_state',
    {
      description: 'Load the current persisted scene state.',
      inputSchema: {},
      outputSchema: sceneStateSchema.shape
    },
    async () =>
      buildReply(
        (await registry.execute('get_scene_state', {})) as {
          locationId: string;
          title: string;
          summary: string;
          activeNpcIds: string[];
          openThreads: string[];
          round: number;
        }
      )
  );

  server.registerTool(
    'update_scene_state',
    {
      description: 'Persist updates to the current scene state.',
      inputSchema: scenePatchSchema,
      outputSchema: {
        ok: z.literal(true),
        scene: sceneStateSchema
      }
    },
    async (patch) =>
      buildReply(
        (await registry.execute('update_scene_state', patch as Record<string, unknown>)) as {
          ok: true;
          scene: {
            locationId: string;
            title: string;
            summary: string;
            activeNpcIds: string[];
            openThreads: string[];
            round: number;
          };
        }
      )
  );

  server.registerTool(
    'save_checkpoint',
    {
      description: 'Persist a recoverable checkpoint before major changes.',
      inputSchema: {
        label: z.string().min(1)
      },
      outputSchema: {
        checkpointId: z.string()
      }
    },
    async ({ label }) =>
      buildReply(
        (await registry.execute('save_checkpoint', {
          label
        })) as {
          checkpointId: string;
        }
      )
  );

  server.registerTool(
    'load_checkpoint',
    {
      description: 'Load a previously saved checkpoint by identifier.',
      inputSchema: {
        checkpointId: z.string().min(1)
      },
      outputSchema: {
        checkpoint: z
          .object({
            party: z.array(
              z.object({
                id: z.string(),
                name: z.string(),
                level: z.number().int(),
                hpCurrent: z.number().int(),
                hpMax: z.number().int()
              })
            ),
            recap: z.string(),
            recentDialogue: z.array(z.string()),
            scene: sceneStateSchema
          })
          .nullable()
      }
    },
    async ({ checkpointId }) =>
      buildReply({
        checkpoint: await registry.execute('load_checkpoint', { checkpointId })
      })
  );

  await server.connect(new StdioServerTransport());
  console.error('codex-dm MCP server running on stdio');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startMcpServer(parseArgs(process.argv.slice(2))).catch((error) => {
    const message = error instanceof Error ? error.message : String(error);

    console.error(message);
    process.exitCode = 1;
  });
}
