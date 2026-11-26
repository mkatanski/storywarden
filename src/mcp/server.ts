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

const characterRuntimeSubjectRefSchema = z.object({
  kind: z.literal('character'),
  id: z.string().min(1)
});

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

const cadenceSnapshotSchema = z.object({
  activeEncounter: z
    .object({
      encounterId: z.string().min(1),
      activeCombatantId: z.string().min(1).nullable(),
      activeTurnNumber: z.number().int().min(0),
      primaryCounter: z
        .object({
          counterKey: z.string().min(1),
          value: z.number().int().min(0).nullable()
        })
        .nullable(),
      combatants: z.array(
        z.object({
          combatantId: z.string().min(1),
          displayName: z.string().min(1),
          sideKey: z.string().min(1).optional(),
          initiativeRank: z.number().int().optional(),
          initiativeScore: z.number().int().optional(),
          participationStatus: z.string().min(1)
        })
      ),
      activeCombatantSlots: z.array(
        z.object({
          slotKey: z.string().min(1),
          state: z.enum(['open', 'consumed', 'unavailable'])
        })
      )
    })
    .nullable(),
  activeTravel: z
    .object({
      paceId: z.string().min(1)
    })
    .nullable(),
  activeRest: z
    .object({
      restKindId: z.string().min(1),
      status: z.enum(['in_progress', 'completed', 'interrupted'])
    })
    .nullable(),
  elapsed: z.array(
    z.object({
      scopeType: z.enum(['session', 'encounter', 'combatant', 'character']),
      scopeId: z.string().min(1),
      unit: z.string().min(1),
      totalAmount: z.number().int().min(0)
    })
  ),
  counters: z.array(
    z.object({
      scopeType: z.enum(['session', 'encounter', 'combatant', 'character']),
      scopeId: z.string().min(1),
      counterKey: z.string().min(1),
      value: z.number().int().min(0)
    })
  )
});

const cadenceMutationResultSchema = z.object({
  ok: z.literal(true),
  cadence: cadenceSnapshotSchema,
  committedRecords: z.array(
    z.object({
      id: z.string().min(1),
      kind: z.string().min(1),
      scopeType: z.enum(['session', 'encounter', 'combatant', 'character']),
      scopeId: z.string().min(1)
    })
  ),
  derivedContexts: z.array(z.record(z.string(), z.unknown()))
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
    'get_cadence_state',
    {
      description: 'Return the projected cadence state for the active session.',
      inputSchema: {},
      outputSchema: cadenceSnapshotSchema.shape
    },
    async () =>
      buildReply(
        (await registry.execute('get_cadence_state', {})) as z.infer<typeof cadenceSnapshotSchema>
      )
  );

  server.registerTool(
    'start_combat',
    {
      description: 'Start a combat encounter and project the initial initiative and slot state.',
      inputSchema: {
        encounterId: z.string().min(1).optional(),
        counterKey: z.string().min(1),
        combatants: z.array(
          z.object({
            combatantId: z.string().min(1),
            displayName: z.string().min(1),
            subject: runtimeSubjectRefSchema,
            sideKey: z.string().min(1).optional()
          })
        ),
        initiativeOrder: z.array(
          z.object({
            combatantId: z.string().min(1),
            rank: z.number().int().min(1),
            score: z.number().int().optional(),
            tieBreaker: z.number().int().optional()
          })
        ),
        activeCombatantId: z.string().min(1)
      },
      outputSchema: cadenceMutationResultSchema.shape
    },
    async (input) =>
      buildReply(
        (await registry.execute('start_combat', input as Record<string, unknown>)) as z.infer<
          typeof cadenceMutationResultSchema
        >
      )
  );

  server.registerTool(
    'end_combat',
    {
      description: 'End an active combat encounter.',
      inputSchema: {
        encounterId: z.string().min(1)
      },
      outputSchema: cadenceMutationResultSchema.shape
    },
    async ({ encounterId }) =>
      buildReply(
        (await registry.execute('end_combat', {
          encounterId
        })) as z.infer<typeof cadenceMutationResultSchema>
      )
  );

  server.registerTool(
    'add_combatant',
    {
      description: 'Add a combatant to an active encounter.',
      inputSchema: {
        encounterId: z.string().min(1),
        combatantId: z.string().min(1),
        displayName: z.string().min(1),
        subject: runtimeSubjectRefSchema,
        sideKey: z.string().min(1).optional()
      },
      outputSchema: cadenceMutationResultSchema.shape
    },
    async (input) =>
      buildReply(
        (await registry.execute('add_combatant', input as Record<string, unknown>)) as z.infer<
          typeof cadenceMutationResultSchema
        >
      )
  );

  server.registerTool(
    'remove_combatant',
    {
      description: 'Remove a combatant from an active encounter.',
      inputSchema: {
        encounterId: z.string().min(1),
        combatantId: z.string().min(1)
      },
      outputSchema: cadenceMutationResultSchema.shape
    },
    async ({ encounterId, combatantId }) =>
      buildReply(
        (await registry.execute('remove_combatant', {
          encounterId,
          combatantId
        })) as z.infer<typeof cadenceMutationResultSchema>
      )
  );

  server.registerTool(
    'set_initiative_order',
    {
      description: 'Replace the active initiative ordering for an encounter.',
      inputSchema: {
        encounterId: z.string().min(1),
        order: z.array(
          z.object({
            combatantId: z.string().min(1),
            rank: z.number().int().min(1),
            score: z.number().int().optional(),
            tieBreaker: z.number().int().optional()
          })
        )
      },
      outputSchema: cadenceMutationResultSchema.shape
    },
    async ({ encounterId, order }) =>
      buildReply(
        (await registry.execute('set_initiative_order', {
          encounterId,
          order
        })) as z.infer<typeof cadenceMutationResultSchema>
      )
  );

  server.registerTool(
    'advance_round',
    {
      description: 'Advance the encounter counter used for combat rounds or similar cadence.',
      inputSchema: {
        encounterId: z.string().min(1),
        counterKey: z.string().min(1),
        amount: z.number().int().positive()
      },
      outputSchema: cadenceMutationResultSchema.shape
    },
    async ({ encounterId, counterKey, amount }) =>
      buildReply(
        (await registry.execute('advance_round', {
          encounterId,
          counterKey,
          amount
        })) as z.infer<typeof cadenceMutationResultSchema>
      )
  );

  server.registerTool(
    'start_combat_turn',
    {
      description: 'Start a combat turn for the specified combatant.',
      inputSchema: {
        encounterId: z.string().min(1),
        combatantId: z.string().min(1),
        turnNumber: z.number().int().min(1)
      },
      outputSchema: cadenceMutationResultSchema.shape
    },
    async ({ encounterId, combatantId, turnNumber }) =>
      buildReply(
        (await registry.execute('start_combat_turn', {
          encounterId,
          combatantId,
          turnNumber
        })) as z.infer<typeof cadenceMutationResultSchema>
      )
  );

  server.registerTool(
    'end_combat_turn',
    {
      description: 'End a combat turn for the specified combatant.',
      inputSchema: {
        encounterId: z.string().min(1),
        combatantId: z.string().min(1),
        turnNumber: z.number().int().min(1)
      },
      outputSchema: cadenceMutationResultSchema.shape
    },
    async ({ encounterId, combatantId, turnNumber }) =>
      buildReply(
        (await registry.execute('end_combat_turn', {
          encounterId,
          combatantId,
          turnNumber
        })) as z.infer<typeof cadenceMutationResultSchema>
      )
  );

  server.registerTool(
    'consume_action_slot',
    {
      description: 'Consume an open action slot for a combatant.',
      inputSchema: {
        encounterId: z.string().min(1),
        combatantId: z.string().min(1),
        slotKey: z.string().min(1)
      },
      outputSchema: cadenceMutationResultSchema.shape
    },
    async ({ encounterId, combatantId, slotKey }) =>
      buildReply(
        (await registry.execute('consume_action_slot', {
          encounterId,
          combatantId,
          slotKey
        })) as z.infer<typeof cadenceMutationResultSchema>
      )
  );

  server.registerTool(
    'advance_time',
    {
      description: 'Advance elapsed time for the active session.',
      inputSchema: {
        unit: z.string().min(1),
        amount: z.number().int().positive()
      },
      outputSchema: cadenceMutationResultSchema.shape
    },
    async ({ unit, amount }) =>
      buildReply(
        (await registry.execute('advance_time', {
          unit,
          amount
        })) as z.infer<typeof cadenceMutationResultSchema>
      )
  );

  server.registerTool(
    'set_travel_pace',
    {
      description: 'Set or replace the active travel pace projection.',
      inputSchema: {
        travelStateId: z.string().min(1).optional(),
        paceId: z.string().min(1)
      },
      outputSchema: cadenceMutationResultSchema.shape
    },
    async ({ travelStateId, paceId }) =>
      buildReply(
        (await registry.execute('set_travel_pace', {
          ...(travelStateId ? { travelStateId } : {}),
          paceId
        })) as z.infer<typeof cadenceMutationResultSchema>
      )
  );

  server.registerTool(
    'start_rest',
    {
      description: 'Start a rest window for one or more characters.',
      inputSchema: {
        restStateId: z.string().min(1).optional(),
        restKindId: z.string().min(1),
        subjects: z.array(characterRuntimeSubjectRefSchema).min(1)
      },
      outputSchema: cadenceMutationResultSchema.shape
    },
    async ({ restStateId, restKindId, subjects }) =>
      buildReply(
        (await registry.execute('start_rest', {
          ...(restStateId ? { restStateId } : {}),
          restKindId,
          subjects
        })) as z.infer<typeof cadenceMutationResultSchema>
      )
  );

  server.registerTool(
    'complete_rest',
    {
      description: 'Complete the active rest window and apply configured recoveries.',
      inputSchema: {
        restStateId: z.string().min(1),
        elapsed: z.object({
          unit: z.string().min(1),
          amount: z.number().int().positive()
        }),
        interrupted: z.boolean()
      },
      outputSchema: cadenceMutationResultSchema.shape
    },
    async ({ restStateId, elapsed, interrupted }) =>
      buildReply(
        (await registry.execute('complete_rest', {
          restStateId,
          elapsed,
          interrupted
        })) as z.infer<typeof cadenceMutationResultSchema>
      )
  );

  server.registerTool(
    'interrupt_rest',
    {
      description: 'Interrupt the active rest window without applying recoveries.',
      inputSchema: {
        restStateId: z.string().min(1)
      },
      outputSchema: cadenceMutationResultSchema.shape
    },
    async ({ restStateId }) =>
      buildReply(
        (await registry.execute('interrupt_rest', {
          restStateId
        })) as z.infer<typeof cadenceMutationResultSchema>
      )
  );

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
