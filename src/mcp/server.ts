import { pathToFileURL } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import * as z from 'zod/v4';
import { createPersistentToolRegistry } from '../engine/persistent-tool-registry.js';

type CliOptions = {
  campaignId: string;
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

const characterSummarySchema = z.object({
  id: z.string().min(1),
  kind: z.string().min(1),
  displayName: z.string().min(1),
  summary: z.array(z.string()),
  sourceLibraryId: z.string().min(1).optional()
});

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
  actorCharacterId: z.string().min(1),
  opponentCharacterId: z.string().min(1).optional(),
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
      default:
        throw new Error(`Unknown argument: ${argument}`);
    }
  }

  if (
    !campaignId ||
    !dataFile ||
    !systemsRoot ||
    !systemId ||
    !systemVersion ||
    !sessionId
  ) {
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
    'list_characters',
    {
      description: 'List character summaries for the active campaign.',
      inputSchema: {},
      outputSchema: {
        characters: z.array(characterSummarySchema)
      }
    },
    async () =>
      buildReply({
        characters: (await registry.execute('list_characters', {})) as z.infer<
          typeof characterSummarySchema
        >[]
      })
  );

  server.registerTool(
    'export_character_yaml',
    {
      description: 'Write the current character sheet to a campaign YAML file.',
      inputSchema: {
        characterId: z.string().min(1)
      },
      outputSchema: {
        filePath: z.string().min(1)
      }
    },
    async ({ characterId }) =>
      buildReply(
        (await registry.execute('export_character_yaml', { characterId })) as {
          filePath: string;
        }
      )
  );

  server.registerTool(
    'reload_character_yaml',
    {
      description: 'Reload a character sheet from its exported YAML file.',
      inputSchema: {
        characterId: z.string().min(1)
      },
      outputSchema: {
        ok: z.literal(true)
      }
    },
    async ({ characterId }) =>
      buildReply(
        (await registry.execute('reload_character_yaml', { characterId })) as {
          ok: true;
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
            party: z.array(characterSummarySchema),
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

  server.registerTool(
    'resolve_check',
    {
      description: 'Resolve a module-defined check deterministically.',
      inputSchema: {
        profileId: z.string().min(1),
        actorCharacterId: z.string().min(1),
        actor: participantRequestSchema,
        target: difficultyTargetSchema,
        requestedClassification: z.literal('success_with_cost').optional()
      },
      outputSchema: resolutionResultSchema.shape
    },
    async ({ profileId, actorCharacterId, actor, target, requestedClassification }) =>
      buildReply(
        (await registry.execute('resolve_check', {
          profileId,
          actorCharacterId,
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
        actorCharacterId: z.string().min(1),
        actor: participantRequestSchema,
        target: difficultyTargetSchema,
        requestedClassification: z.literal('success_with_cost').optional()
      },
      outputSchema: resolutionResultSchema.shape
    },
    async ({ profileId, actorCharacterId, actor, target, requestedClassification }) =>
      buildReply(
        (await registry.execute('resolve_save', {
          profileId,
          actorCharacterId,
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
        actorCharacterId: z.string().min(1),
        opponentCharacterId: z.string().min(1).optional(),
        actor: participantRequestSchema,
        targetOverride: attackTargetSchema.optional(),
        targetVisibility: z.enum(['public', 'hidden']).optional(),
        requestedClassification: z.literal('success_with_cost').optional()
      },
      outputSchema: resolutionResultSchema.shape
    },
    async ({
      profileId,
      actorCharacterId,
      opponentCharacterId,
      actor,
      targetOverride,
      targetVisibility,
      requestedClassification
    }) =>
      buildReply(
        (await registry.execute('resolve_attack', {
          profileId,
          actorCharacterId,
          opponentCharacterId,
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
        actorCharacterId: z.string().min(1),
        opponentCharacterId: z.string().min(1),
        actor: participantRequestSchema,
        opponent: participantRequestSchema,
        requestedClassification: z.literal('success_with_cost').optional()
      },
      outputSchema: resolutionResultSchema.shape
    },
    async ({
      profileId,
      actorCharacterId,
      opponentCharacterId,
      actor,
      opponent,
      requestedClassification
    }) =>
      buildReply(
        (await registry.execute('resolve_contest', {
          profileId,
          actorCharacterId,
          opponentCharacterId,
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
  startMcpServer(parseArgs(process.argv.slice(2))).catch((error) => {
    const message = error instanceof Error ? error.message : String(error);

    console.error(message);
    process.exitCode = 1;
  });
}
