import { pathToFileURL } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import * as z from 'zod/v4';
import { createSystemRuntimeSupport } from '../app/system-runtime-support.js';
import { createPersistentToolRegistry } from '../engine/persistent-tool-registry.js';
import { loadSystemModule } from '../modules/module-loader.js';
import { resolveContainedPath } from '../modules/module-root.js';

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

const runtimeSubjectRefSchema = z
  .object({
    kind: z.enum(['character', 'encounter_entity']),
    id: z.string().min(1)
  })
  .strict();

const rollEdgeSchema = z.object({
  advantageCount: z.number().int().min(0),
  disadvantageCount: z.number().int().min(0)
});

const participantRequestSchema = z.discriminatedUnion('source', [
  z.object({
    source: z.enum(['rolled', 'hidden_roll']),
    seed: z.number().int(),
    edge: rollEdgeSchema.optional()
  }),
  z.object({
    source: z.literal('passive'),
    reasonCode: z.string().min(1)
  }),
  z.object({
    source: z.literal('auto'),
    reasonCode: z.string().min(1)
  })
]);

const resolutionModifierSchema = z.object({
  label: z.string().min(1),
  value: z.number(),
  source: z.enum(['profile', 'module_sheet', 'derived_cache', 'ad_hoc'])
});

export const resolutionRollSchema = z.object({
  notation: z.enum(['1d20', '2d20']),
  seed: z.number().int(),
  rolls: z.array(z.number().int()),
  kept: z.array(z.number().int()),
  dropped: z.array(z.number().int()).optional(),
  modifier: z.number(),
  total: z.number(),
  naturalD20: z.number().int()
});

const difficultyTargetSchema = z.object({
  kind: z.literal('dc'),
  value: z.number(),
  label: z.string().min(1).optional(),
  visibility: z.enum(['public', 'hidden'])
});

const attackTargetSchema = z.object({
  kind: z.enum(['armor_class', 'dc']),
  value: z.number(),
  visibility: z.enum(['public', 'hidden'])
});

const opposedTotalTargetSchema = z.object({
  kind: z.literal('opposed_total'),
  participant: z.literal('opponent'),
  value: z.number(),
  visibility: z.enum(['public', 'hidden'])
});

export const resolutionResultSchema = z.object({
  kind: z.enum(['check', 'save', 'attack', 'contest']),
  profileId: z.string().min(1),
  sourceOfResolution: z.enum(['rolled', 'hidden_roll', 'passive', 'auto']),
  rollVisibility: z.enum(['public', 'hidden']),
  classification: z.enum(['success', 'success_with_cost', 'failure']),
  appliedRollMode: z.enum(['normal', 'advantage', 'disadvantage']).optional(),
  reasonCode: z.string().min(1).optional(),
  actorSubject: runtimeSubjectRefSchema,
  opponentSubject: runtimeSubjectRefSchema.optional(),
  rolls: z.array(resolutionRollSchema),
  modifiers: z.array(resolutionModifierSchema),
  opponentModifiers: z.array(resolutionModifierSchema).optional(),
  total: z.number(),
  target: z.union([difficultyTargetSchema, attackTargetSchema, opposedTotalTargetSchema]),
  specialFlags: z.array(z.enum(['nat_1', 'nat_20']))
});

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

  server.registerTool(
    'resolve_check',
    {
      description: 'Resolve a module-defined check deterministically.',
      inputSchema: {
        profileId: z.string().min(1),
        actorSubject: runtimeSubjectRefSchema,
        actor: participantRequestSchema,
        target: difficultyTargetSchema,
        requestedClassification: z.literal('success_with_cost').optional()
      },
      outputSchema: resolutionResultSchema.shape
    },
    async ({ profileId, actorSubject, actor, target, requestedClassification }) =>
      buildReply(
        (await registry.execute('resolve_check', {
          profileId,
          actorSubject,
          actor,
          target,
          requestedClassification
        })) as Record<string, unknown>
      )
  );

  server.registerTool(
    'resolve_save',
    {
      description: 'Resolve a module-defined save deterministically.',
      inputSchema: {
        profileId: z.string().min(1),
        actorSubject: runtimeSubjectRefSchema,
        actor: participantRequestSchema,
        target: difficultyTargetSchema,
        requestedClassification: z.literal('success_with_cost').optional()
      },
      outputSchema: resolutionResultSchema.shape
    },
    async ({ profileId, actorSubject, actor, target, requestedClassification }) =>
      buildReply(
        (await registry.execute('resolve_save', {
          profileId,
          actorSubject,
          actor,
          target,
          requestedClassification
        })) as Record<string, unknown>
      )
  );

  server.registerTool(
    'resolve_attack',
    {
      description: 'Resolve a module-defined attack deterministically.',
      inputSchema: {
        profileId: z.string().min(1),
        actorSubject: runtimeSubjectRefSchema,
        opponentSubject: runtimeSubjectRefSchema.optional(),
        actor: participantRequestSchema,
        targetOverride: attackTargetSchema.optional(),
        targetVisibility: z.enum(['public', 'hidden']).optional(),
        requestedClassification: z.literal('success_with_cost').optional()
      },
      outputSchema: resolutionResultSchema.shape
    },
    async ({
      profileId,
      actorSubject,
      opponentSubject,
      actor,
      targetOverride,
      targetVisibility,
      requestedClassification
    }) =>
      buildReply(
        (await registry.execute('resolve_attack', {
          profileId,
          actorSubject,
          opponentSubject,
          actor,
          targetOverride,
          targetVisibility,
          requestedClassification
        })) as Record<string, unknown>
      )
  );

  server.registerTool(
    'resolve_contest',
    {
      description: 'Resolve a module-defined contest deterministically.',
      inputSchema: {
        profileId: z.string().min(1),
        actorSubject: runtimeSubjectRefSchema,
        opponentSubject: runtimeSubjectRefSchema,
        actor: participantRequestSchema,
        opponent: participantRequestSchema,
        requestedClassification: z.literal('success_with_cost').optional()
      },
      outputSchema: resolutionResultSchema.shape
    },
    async ({
      profileId,
      actorSubject,
      opponentSubject,
      actor,
      opponent,
      requestedClassification
    }) =>
      buildReply(
        (await registry.execute('resolve_contest', {
          profileId,
          actorSubject,
          opponentSubject,
          actor,
          opponent,
          requestedClassification
        })) as Record<string, unknown>
      )
  );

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
