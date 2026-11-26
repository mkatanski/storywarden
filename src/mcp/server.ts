import { pathToFileURL } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import * as z from 'zod/v4';
import { createSystemRuntimeSupport } from '../app/system-runtime-support.js';
import { createPersistentToolRegistry } from '../engine/persistent-tool-registry.js';
import { loadSystemModule } from '../modules/module-loader.js';
import { resolveContainedPath } from '../modules/module-root.js';

type CliOptions = {
  campaignId: string;
  dataFile: string;
  systemsRoot: string;
  systemId: string;
  systemVersion: string;
  sessionId: string;
  turnContextFile?: string;
};

const ruleHitSchema = z.object({
  packId: z.string(),
  sectionId: z.string(),
  title: z.string(),
  text: z.string()
});

const packScopedRefSchema = z.object({
  kind: z.string().min(1),
  id: z.string().min(1)
});

const compendiumFacetSchema = z.discriminatedUnion('type', [
  z.object({
    key: z.string().min(1),
    type: z.literal('string'),
    value: z.string().min(1)
  }),
  z.object({
    key: z.string().min(1),
    type: z.literal('string[]'),
    values: z.array(z.string().min(1)).min(1)
  }),
  z.object({
    key: z.string().min(1),
    type: z.literal('number'),
    value: z.number()
  }),
  z.object({
    key: z.string().min(1),
    type: z.literal('boolean'),
    value: z.boolean()
  })
]);

const sourceAttributionSchema = z.object({
  sourceId: z.string().min(1),
  citation: z.string().min(1),
  locator: z.string().min(1).optional(),
  excerptRef: z.string().min(1).optional()
});

const relationshipEdgeSchema = z.object({
  kind: z.string().min(1),
  target: packScopedRefSchema,
  qualifiers: z.array(compendiumFacetSchema)
});

const rulesSectionEnvelopeSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  summary: z.string().min(1).optional(),
  text: z.string().min(1),
  sectionType: z.string().min(1).optional(),
  tags: z.array(z.string().min(1)),
  linkedRules: z.array(packScopedRefSchema),
  relationships: z.array(relationshipEdgeSchema),
  source: z.array(sourceAttributionSchema)
});

const compendiumRecordSchema = z.object({
  kind: z.string().min(1),
  id: z.string().min(1),
  name: z.string().min(1),
  aliases: z.array(z.string()),
  summary: z.string().min(1),
  text: z.string().min(1).optional(),
  tags: z.array(z.string()),
  facets: z.array(compendiumFacetSchema),
  linkedRules: z.array(packScopedRefSchema),
  relationships: z.array(relationshipEdgeSchema),
  source: z.array(sourceAttributionSchema),
  data: z.unknown()
});

const compendiumRelationshipSchema = z.object({
  kind: z.string().min(1),
  source: packScopedRefSchema,
  target: packScopedRefSchema,
  qualifiers: z.array(compendiumFacetSchema)
});

const relatedCompendiumSchema = z.object({
  relationship: compendiumRelationshipSchema,
  record: compendiumRecordSchema
});

const playBundleSchema = z.object({
  recipeId: z.string().min(1),
  focusRefs: z.array(packScopedRefSchema),
  records: z.array(compendiumRecordSchema),
  rulesSections: z.array(rulesSectionEnvelopeSchema),
  relationships: z.array(compendiumRelationshipSchema)
});

const sceneStateSchema = z.object({
  locationId: z.string().min(1),
  title: z.string().min(1),
  summary: z.string(),
  activeNpcIds: z.array(z.string()),
  openThreads: z.array(z.string()),
  round: z.number().int().min(0)
});

const runtimeVisibilitySchema = z.enum(['public', 'gm_hidden', 'owner_audit', 'reveal_later']);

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

export const runtimeResourceStateSchema = z.object({
  characterId: z.string().min(1),
  resourceId: z.string().min(1),
  currentValue: z.number().int(),
  maxValue: z.number().int(),
  visibility: runtimeVisibilitySchema
});

export const runtimeEffectStateSchema = z.object({
  id: z.string().min(1),
  characterId: z.string().min(1),
  effectId: z.string().min(1),
  status: z.enum(['active', 'expired', 'removed', 'superseded']),
  visibility: runtimeVisibilitySchema,
  exclusiveSlotKey: z.string().min(1).optional(),
  durationJson: z.string(),
  stateJson: z.string()
});

export const runtimeStateEnvelopeSchema = z.object({
  characterId: z.string().min(1),
  resources: z.array(runtimeResourceStateSchema),
  effects: z.array(runtimeEffectStateSchema)
});

const ownedItemLocationSchema = z.enum(['carried', 'equipped', 'assigned']);

const ownedItemInstanceSchema = z.object({
  id: z.string().min(1),
  owner: runtimeSubjectRefSchema,
  itemRef: packScopedRefSchema,
  quantity: z.number().int().min(1),
  location: ownedItemLocationSchema,
  assignmentKey: z.string().min(1).optional(),
  moduleState: z.record(z.string(), z.unknown()),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1)
});

const listOwnedItemsEnvelopeSchema = z.object({
  items: z.array(ownedItemInstanceSchema)
});

const grantedPowerStateSchema = z.object({
  owner: runtimeSubjectRefSchema,
  powerRef: packScopedRefSchema,
  source: z.string().min(1)
});

const preparedPowerStateSchema = z.object({
  owner: runtimeSubjectRefSchema,
  powerRef: packScopedRefSchema,
  preparedAt: z.string().min(1)
});

const powerStateSchema = z.object({
  granted: z.array(grantedPowerStateSchema),
  prepared: z.array(preparedPowerStateSchema)
});

const instantiatedEncounterEntitySchema = z.object({
  id: z.string().min(1),
  encounterId: z.string().min(1),
  blueprintRef: packScopedRefSchema,
  displayName: z.string().min(1),
  summary: z.array(z.string()),
  sideKey: z.string().min(1).optional(),
  moduleState: z.record(z.string(), z.unknown()),
  status: z.enum(['active', 'removed']),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1)
});

const encounterEntityRemovalSchema = z.object({
  entityId: z.string().min(1),
  removedCombatantIds: z.array(z.string().min(1))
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

const runtimeDurationSchema: z.ZodType<
  | { kind: 'indefinite' }
  | { kind: 'elapsed_time'; unit: string; remaining: number }
  | { kind: 'step_count'; counter: string; remaining: number }
  | { kind: 'until_recovery'; recoveryId: string }
> = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('indefinite')
  }),
  z.object({
    kind: z.literal('elapsed_time'),
    unit: z.string().min(1),
    remaining: z.number().int().positive()
  }),
  z.object({
    kind: z.literal('step_count'),
    counter: z.string().min(1),
    remaining: z.number().int().positive()
  }),
  z.object({
    kind: z.literal('until_recovery'),
    recoveryId: z.string().min(1)
  })
]);

const effectExpiryContextSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('elapsed_time'),
    unit: z.string().min(1),
    amount: z.number().int().positive()
  }),
  z.object({
    kind: z.literal('step_advanced'),
    counter: z.string().min(1),
    amount: z.number().int().positive()
  }),
  z.object({
    kind: z.literal('recovery_completed'),
    recoveryId: z.string().min(1)
  })
]);

const recoveryContextSchema = z.object({
  elapsed: z.object({
    unit: z.string().min(1),
    amount: z.number().int().positive()
  }),
  interrupted: z.boolean()
});

const resourceMutationSchema = z.object({
  characterId: z.string().min(1),
  resourceId: z.string().min(1),
  changeKind: z.enum(['spent', 'restored', 'set']),
  before: z.object({
    currentValue: z.number().int(),
    maxValue: z.number().int()
  }),
  after: z.object({
    currentValue: z.number().int(),
    maxValue: z.number().int()
  }),
  reasonCode: z.string().min(1),
  visibility: runtimeVisibilitySchema
});

const applyEffectResultSchema = z.object({
  effectStateId: z.string().min(1),
  effectId: z.string().min(1),
  characterId: z.string().min(1),
  changeKind: z.literal('applied'),
  status: z.literal('active'),
  reasonCode: z.string().min(1),
  visibility: runtimeVisibilitySchema,
  supersededEffectStateId: z.string().min(1).optional()
});

const removeEffectResultSchema = z.object({
  effectStateId: z.string().min(1),
  effectId: z.string().min(1),
  characterId: z.string().min(1),
  changeKind: z.literal('removed'),
  reasonCode: z.string().min(1),
  visibility: runtimeVisibilitySchema
});

const durationUpdateSchema = z.object({
  effectStateId: z.string().min(1),
  duration: runtimeDurationSchema
});

const effectExpiryEvaluationSchema = z.object({
  expiringEffectIds: z.array(z.string().min(1)),
  durationUpdates: z.array(durationUpdateSchema)
});

const expireEffectsResultSchema = z.object({
  expiredEffectIds: z.array(z.string().min(1)),
  durationUpdates: z.array(durationUpdateSchema),
  reasonCode: z.string().min(1)
});

const recoveryApplicationResultSchema = z.object({
  characterId: z.string().min(1),
  recoveryId: z.string().min(1),
  reasonCode: z.string().min(1),
  resourceChanges: z.array(resourceMutationSchema),
  effectChanges: z.array(removeEffectResultSchema)
});

// MCP tool schemas must be expressible in JSON Schema, and JSON-RPC arguments cannot carry a
// bigint, so ids accepted over MCP are strings or numbers only. The engine registry still
// accepts bigint ids from in-process callers.
const narrativeIdSchema = z.union([z.string().min(1), z.number()]);
const narrativeRefKindSchema = z.enum(['character', 'npc', 'location', 'campaign']);
const narrativeRegisterRefKindSchema = z.enum(['npc', 'location']);
const narrativePromotionSchema = z.enum(['none', 'gm_context', 'mechanical_candidate']);
const narrativeScopeSchema = z.enum(['scene', 'session', 'campaign']);
const narrativeStateTypeSchema = z.enum(['relationship', 'consequence', 'thread']);
const narrativeThreadNextStatusSchema = z.enum(['open', 'advanced']);
const narrativeTerminalStatusSchema = z.enum(['retired', 'superseded', 'resolved', 'closed']);
const narrativeRefRowSchema = z
  .object({
    campaignId: z.string().min(1),
    refKind: narrativeRegisterRefKindSchema,
    refId: z.string().min(1),
    displayName: z.string().min(1),
    status: z.enum(['active', 'retired']),
    metadataJson: z.string(),
    createdAt: z.string(),
    updatedAt: z.string()
  })
  .strict();
const relationshipStateRowSchema = z
  .object({
    id: z.string().min(1),
    campaignId: z.string().min(1),
    kind: z.string().min(1),
    sourceRefKind: narrativeRefKindSchema,
    sourceRefId: z.string().min(1),
    targetRefKind: narrativeRefKindSchema,
    targetRefId: z.string().min(1),
    summary: z.string().min(1),
    visibility: runtimeVisibilitySchema,
    promotion: z.enum(['none', 'gm_context', 'mechanical_candidate']),
    status: z.enum(['active', 'retired', 'superseded']),
    strengthValue: z.number().nullable(),
    rankKey: z.string().min(1).nullable(),
    createdAt: z.string(),
    updatedAt: z.string()
  })
  .strict();
const narrativeConsequenceRowSchema = z
  .object({
    id: z.string().min(1),
    campaignId: z.string().min(1),
    kind: z.string().min(1),
    subjectRefKind: narrativeRefKindSchema.nullable(),
    subjectRefId: z.string().min(1).nullable(),
    targetRefKind: narrativeRefKindSchema.nullable(),
    targetRefId: z.string().min(1).nullable(),
    scope: narrativeScopeSchema,
    summary: z.string().min(1),
    detailJson: z.string(),
    visibility: runtimeVisibilitySchema,
    promotion: z.enum(['none', 'gm_context', 'mechanical_candidate']),
    status: z.enum(['active', 'resolved', 'superseded', 'retired']),
    createdAt: z.string(),
    updatedAt: z.string()
  })
  .strict();
const narrativeThreadRowSchema = z
  .object({
    id: z.string().min(1),
    campaignId: z.string().min(1),
    kind: z.string().min(1),
    title: z.string().min(1),
    subjectRefKind: narrativeRefKindSchema.nullable(),
    subjectRefId: z.string().min(1).nullable(),
    targetRefKind: narrativeRefKindSchema.nullable(),
    targetRefId: z.string().min(1).nullable(),
    summary: z.string().min(1),
    visibility: runtimeVisibilitySchema,
    promotion: z.enum(['none', 'gm_context', 'mechanical_candidate']),
    status: z.enum(['open', 'advanced', 'resolved', 'closed', 'superseded']),
    createdAt: z.string(),
    updatedAt: z.string()
  })
  .strict();
const narrativeStateRowSchema = z.union([
  relationshipStateRowSchema,
  narrativeConsequenceRowSchema,
  narrativeThreadRowSchema
]);
const promoteNarrativeStateResultSchema = narrativeStateRowSchema;
const resolveNarrativeStateResultSchema = z
  .object({
    stateType: narrativeStateTypeSchema,
    stateId: z.string().min(1),
    fromStatus: z.string().min(1),
    toStatus: z.enum(['retired', 'superseded', 'resolved', 'closed']),
    reasonCode: z.string().min(1),
    row: narrativeStateRowSchema,
    replacementStateId: z.string().min(1).optional()
  })
  .strict();
const listNarrativeStateResultSchema = z
  .object({
    relationships: z.array(relationshipStateRowSchema),
    consequences: z.array(narrativeConsequenceRowSchema),
    threads: z.array(narrativeThreadRowSchema)
  })
  .strict();
const narrativeInfluenceExplanationSchema = z
  .object({
    explanationRef: z.string().min(1),
    eventId: z.number().int().nullable(),
    turnId: z.string().min(1),
    policyVersionId: z.number().int(),
    stateIds: z.array(z.string().min(1)),
    visibility: runtimeVisibilitySchema,
    decisionKind: z.literal('narrative_influence'),
    summary: z.string().min(1),
    outcomeEventId: z.number().int().nullable(),
    createdAt: z.string()
  })
  .strict();
const narrativeRefInputSchema = z
  .object({
    kind: narrativeRefKindSchema,
    id: narrativeIdSchema
  })
  .strict();
const registerNarrativeRefInputSchema = z
  .object({
    refKind: narrativeRegisterRefKindSchema,
    refId: narrativeIdSchema,
    displayName: z.string().min(1),
    metadata: z.record(z.string(), z.unknown()).optional()
  })
  .strict();
const upsertRelationshipStateInputSchema = z
  .object({
    kind: z.string().min(1),
    source: narrativeRefInputSchema,
    target: narrativeRefInputSchema,
    summary: z.string().min(1),
    visibility: runtimeVisibilitySchema.optional(),
    promotion: narrativePromotionSchema.optional(),
    strengthValue: z.number().optional(),
    rankKey: z.string().min(1).optional()
  })
  .strict();
const recordNarrativeConsequenceInputSchema = z
  .object({
    kind: z.string().min(1),
    subject: narrativeRefInputSchema.optional(),
    target: narrativeRefInputSchema.optional(),
    scope: narrativeScopeSchema,
    summary: z.string().min(1),
    detail: z.record(z.string(), z.unknown()),
    visibility: runtimeVisibilitySchema.optional(),
    promotion: narrativePromotionSchema.optional()
  })
  .strict();
const advanceNarrativeThreadInputSchema = z
  .object({
    threadId: narrativeIdSchema.optional(),
    kind: z.string().min(1),
    title: z.string().min(1),
    subject: narrativeRefInputSchema.optional(),
    target: narrativeRefInputSchema.optional(),
    summary: z.string().min(1),
    visibility: runtimeVisibilitySchema.optional(),
    promotion: narrativePromotionSchema.optional(),
    nextStatus: narrativeThreadNextStatusSchema.optional()
  })
  .strict();
const promoteNarrativeStateInputSchema = z
  .object({
    stateType: narrativeStateTypeSchema,
    stateId: narrativeIdSchema,
    promotion: narrativePromotionSchema
  })
  .strict();
const resolveNarrativeStateInputSchema = z
  .object({
    stateType: narrativeStateTypeSchema,
    stateId: narrativeIdSchema,
    terminalStatus: narrativeTerminalStatusSchema,
    reasonCode: z.string().min(1),
    replacementStateId: narrativeIdSchema.optional()
  })
  .strict();
const listNarrativeStateInputSchema = z.object({}).strict();
const recordNarrativeInfluenceInputSchema = z
  .object({
    stateIds: z.array(narrativeIdSchema).min(1),
    outcomeEventId: z.number().int().optional(),
    summary: z.string().min(1)
  })
  .strict();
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
    'list_owned_items',
    {
      description: 'List canonical owned item instances for one runtime subject.',
      inputSchema: {
        owner: runtimeSubjectRefSchema
      },
      outputSchema: listOwnedItemsEnvelopeSchema.shape
    },
    async ({ owner }) =>
      buildReply(
        (await registry.execute('list_owned_items', {
          owner
        })) as z.infer<typeof listOwnedItemsEnvelopeSchema>
      )
  );

  server.registerTool(
    'grant_owned_item',
    {
      description: 'Grant a canonical owned item instance to one runtime subject.',
      inputSchema: {
        owner: runtimeSubjectRefSchema,
        itemRef: packScopedRefSchema,
        quantity: z.number().int().min(1)
      },
      outputSchema: ownedItemInstanceSchema.shape
    },
    async ({ owner, itemRef, quantity }) =>
      buildReply(
        (await registry.execute('grant_owned_item', {
          owner,
          itemRef,
          quantity
        })) as z.infer<typeof ownedItemInstanceSchema>
      )
  );

  server.registerTool(
    'set_owned_item_location',
    {
      description: 'Update the canonical location and assignment for one owned item instance.',
      inputSchema: {
        itemInstanceId: z.string().min(1),
        location: ownedItemLocationSchema,
        assignmentKey: z.string().min(1).optional()
      },
      outputSchema: ownedItemInstanceSchema.shape
    },
    async ({ itemInstanceId, location, assignmentKey }) =>
      buildReply(
        (await registry.execute('set_owned_item_location', {
          itemInstanceId,
          location,
          ...(assignmentKey ? { assignmentKey } : {})
        })) as z.infer<typeof ownedItemInstanceSchema>
      )
  );

  server.registerTool(
    'list_power_state',
    {
      description: 'List granted and prepared power state for one runtime subject.',
      inputSchema: {
        owner: runtimeSubjectRefSchema
      },
      outputSchema: powerStateSchema.shape
    },
    async ({ owner }) =>
      buildReply(
        (await registry.execute('list_power_state', {
          owner
        })) as z.infer<typeof powerStateSchema>
      )
  );

  server.registerTool(
    'prepare_power',
    {
      description: 'Persist prepared runtime power state for one runtime subject.',
      inputSchema: {
        owner: runtimeSubjectRefSchema,
        powerRef: packScopedRefSchema
      },
      outputSchema: preparedPowerStateSchema.shape
    },
    async ({ owner, powerRef }) =>
      buildReply(
        (await registry.execute('prepare_power', {
          owner,
          powerRef
        })) as z.infer<typeof preparedPowerStateSchema>
      )
  );

  server.registerTool(
    'unprepare_power',
    {
      description: 'Remove prepared runtime power state for one runtime subject.',
      inputSchema: {
        owner: runtimeSubjectRefSchema,
        powerRef: packScopedRefSchema
      },
      outputSchema: {
        ok: z.literal(true)
      }
    },
    async ({ owner, powerRef }) =>
      buildReply(
        (await registry.execute('unprepare_power', {
          owner,
          powerRef
        })) as { ok: true }
      )
  );

  server.registerTool(
    'get_character_runtime_state',
    {
      description: 'Return live runtime resources and active effects for one character.',
      inputSchema: {
        characterId: z.string().min(1)
      },
      outputSchema: runtimeStateEnvelopeSchema.shape
    },
    async ({ characterId }) =>
      buildReply(
        (await registry.execute('get_character_runtime_state', { characterId })) as z.infer<
          typeof runtimeStateEnvelopeSchema
        >
      )
  );

  server.registerTool(
    'spend_resource',
    {
      description: 'Spend a live runtime resource from a character.',
      inputSchema: {
        characterId: z.string().min(1),
        resourceId: z.string().min(1),
        amount: z.number().int().min(1),
        reasonCode: z.string().min(1)
      },
      outputSchema: resourceMutationSchema.shape
    },
    async ({ characterId, resourceId, amount, reasonCode }) =>
      buildReply(
        (await registry.execute('spend_resource', {
          characterId,
          resourceId,
          amount,
          reasonCode
        })) as z.infer<typeof resourceMutationSchema>
      )
  );

  server.registerTool(
    'restore_resource',
    {
      description: 'Restore a live runtime resource for a character.',
      inputSchema: {
        characterId: z.string().min(1),
        resourceId: z.string().min(1),
        amount: z.number().int().min(1),
        reasonCode: z.string().min(1)
      },
      outputSchema: resourceMutationSchema.shape
    },
    async ({ characterId, resourceId, amount, reasonCode }) =>
      buildReply(
        (await registry.execute('restore_resource', {
          characterId,
          resourceId,
          amount,
          reasonCode
        })) as z.infer<typeof resourceMutationSchema>
      )
  );

  server.registerTool(
    'set_resource_value',
    {
      description: 'Set a live runtime resource to an exact value.',
      inputSchema: {
        characterId: z.string().min(1),
        resourceId: z.string().min(1),
        value: z.number().int().min(0),
        reasonCode: z.string().min(1)
      },
      outputSchema: resourceMutationSchema.shape
    },
    async ({ characterId, resourceId, value, reasonCode }) =>
      buildReply(
        (await registry.execute('set_resource_value', {
          characterId,
          resourceId,
          value,
          reasonCode
        })) as z.infer<typeof resourceMutationSchema>
      )
  );

  server.registerTool(
    'apply_effect',
    {
      description: 'Apply a live runtime effect to a character.',
      inputSchema: {
        characterId: z.string().min(1),
        effectId: z.string().min(1),
        reasonCode: z.string().min(1),
        state: z.record(z.string(), z.unknown()).optional()
      },
      outputSchema: applyEffectResultSchema.shape
    },
    async ({ characterId, effectId, reasonCode, state }) =>
      buildReply(
        (await registry.execute('apply_effect', {
          characterId,
          effectId,
          reasonCode,
          ...(state ? { state } : {})
        })) as z.infer<typeof applyEffectResultSchema>
      )
  );

  server.registerTool(
    'remove_effect',
    {
      description: 'Remove one active runtime effect.',
      inputSchema: {
        effectStateId: z.union([z.string().min(1), z.number().int()]),
        reasonCode: z.string().min(1)
      },
      outputSchema: removeEffectResultSchema.shape
    },
    async ({ effectStateId, reasonCode }) =>
      buildReply(
        (await registry.execute('remove_effect', {
          effectStateId,
          reasonCode
        })) as z.infer<typeof removeEffectResultSchema>
      )
  );

  server.registerTool(
    'evaluate_effect_expiry',
    {
      description: 'Evaluate which active effects should expire for a progression context.',
      inputSchema: {
        characterId: z.string().min(1),
        context: effectExpiryContextSchema
      },
      outputSchema: effectExpiryEvaluationSchema.shape
    },
    async ({ characterId, context }) =>
      buildReply(
        (await registry.execute('evaluate_effect_expiry', {
          characterId,
          context
        })) as z.infer<typeof effectExpiryEvaluationSchema>
      )
  );

  server.registerTool(
    'expire_effects',
    {
      description: 'Commit effect expiry and duration updates after evaluation.',
      inputSchema: {
        effectStateIds: z.array(z.union([z.string().min(1), z.number().int()])),
        durationUpdates: z.array(durationUpdateSchema),
        reasonCode: z.string().min(1)
      },
      outputSchema: expireEffectsResultSchema.shape
    },
    async ({ effectStateIds, durationUpdates, reasonCode }) =>
      buildReply(
        (await registry.execute('expire_effects', {
          effectStateIds,
          durationUpdates,
          reasonCode
        })) as z.infer<typeof expireEffectsResultSchema>
      )
  );

  server.registerTool(
    'apply_recovery',
    {
      description: 'Apply a module-defined recovery to runtime resources and effects.',
      inputSchema: {
        characterId: z.string().min(1),
        recoveryId: z.union([z.string().min(1), z.number().int()]),
        context: recoveryContextSchema,
        reasonCode: z.string().min(1)
      },
      outputSchema: recoveryApplicationResultSchema.shape
    },
    async ({ characterId, recoveryId, context, reasonCode }) =>
      buildReply(
        (await registry.execute('apply_recovery', {
          characterId,
          recoveryId,
          context,
          reasonCode
        })) as z.infer<typeof recoveryApplicationResultSchema>
      )
  );

  server.registerTool(
    'register_narrative_ref',
    {
      description: 'Register or refresh a narrative reference for the active campaign.',
      inputSchema: registerNarrativeRefInputSchema,
      outputSchema: narrativeRefRowSchema
    },
    async (input) =>
      buildReply(
        (await registry.execute(
          'register_narrative_ref',
          input as Record<string, unknown>
        )) as z.infer<typeof narrativeRefRowSchema>
      )
  );

  server.registerTool(
    'upsert_relationship_state',
    {
      description: 'Create or update a narrative relationship state.',
      inputSchema: upsertRelationshipStateInputSchema,
      outputSchema: relationshipStateRowSchema
    },
    async (input) =>
      buildReply(
        (await registry.execute(
          'upsert_relationship_state',
          input as Record<string, unknown>
        )) as z.infer<typeof relationshipStateRowSchema>
      )
  );

  server.registerTool(
    'record_narrative_consequence',
    {
      description: 'Record a narrative consequence tied to the current campaign.',
      inputSchema: recordNarrativeConsequenceInputSchema,
      outputSchema: narrativeConsequenceRowSchema
    },
    async (input) =>
      buildReply(
        (await registry.execute(
          'record_narrative_consequence',
          input as Record<string, unknown>
        )) as z.infer<typeof narrativeConsequenceRowSchema>
      )
  );

  server.registerTool(
    'advance_narrative_thread',
    {
      description: 'Advance or create a narrative thread.',
      inputSchema: advanceNarrativeThreadInputSchema,
      outputSchema: narrativeThreadRowSchema
    },
    async (input) =>
      buildReply(
        (await registry.execute(
          'advance_narrative_thread',
          input as Record<string, unknown>
        )) as z.infer<typeof narrativeThreadRowSchema>
      )
  );

  server.registerTool(
    'promote_narrative_state',
    {
      description: 'Promote a narrative state into a more prominent tier.',
      inputSchema: promoteNarrativeStateInputSchema,
      outputSchema: promoteNarrativeStateResultSchema
    },
    async (input) =>
      buildReply(
        (await registry.execute(
          'promote_narrative_state',
          input as Record<string, unknown>
        )) as z.infer<typeof promoteNarrativeStateResultSchema>
      )
  );

  server.registerTool(
    'resolve_narrative_state',
    {
      description: 'Resolve a narrative state into a terminal status.',
      inputSchema: resolveNarrativeStateInputSchema,
      outputSchema: resolveNarrativeStateResultSchema
    },
    async (input) =>
      buildReply(
        (await registry.execute(
          'resolve_narrative_state',
          input as Record<string, unknown>
        )) as z.infer<typeof resolveNarrativeStateResultSchema>
      )
  );

  server.registerTool(
    'list_narrative_state',
    {
      description: 'List the campaign narrative state snapshot.',
      inputSchema: listNarrativeStateInputSchema,
      outputSchema: listNarrativeStateResultSchema
    },
    async () =>
      buildReply(
        (await registry.execute('list_narrative_state', {})) as z.infer<
          typeof listNarrativeStateResultSchema
        >
      )
  );

  if (options.turnContextFile) {
    server.registerTool(
      'record_narrative_influence',
      {
        description: 'Record a narrative influence explanation linked to the current turn.',
        inputSchema: recordNarrativeInfluenceInputSchema,
        outputSchema: narrativeInfluenceExplanationSchema
      },
      async (input) =>
        buildReply(
          (await registry.execute(
            'record_narrative_influence',
            input as Record<string, unknown>
          )) as z.infer<typeof narrativeInfluenceExplanationSchema>
        )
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
    'instantiate_encounter_entity',
    {
      description: 'Instantiate a creature blueprint into a light encounter entity.',
      inputSchema: {
        encounterId: z.string().min(1),
        blueprintRef: packScopedRefSchema,
        displayNameOverride: z.string().min(1).optional(),
        sideKey: z.string().min(1).optional()
      },
      outputSchema: instantiatedEncounterEntitySchema.shape
    },
    async ({ encounterId, blueprintRef, displayNameOverride, sideKey }) =>
      buildReply(
        (await registry.execute('instantiate_encounter_entity', {
          encounterId,
          blueprintRef,
          ...(displayNameOverride ? { displayNameOverride } : {}),
          ...(sideKey ? { sideKey } : {})
        })) as z.infer<typeof instantiatedEncounterEntitySchema>
      )
  );

  server.registerTool(
    'remove_encounter_entity',
    {
      description:
        'Remove an encounter entity and clean up combatant membership and live subject state.',
      inputSchema: {
        entityId: z.string().min(1),
        reasonCode: z.string().min(1)
      },
      outputSchema: encounterEntityRemovalSchema.shape
    },
    async ({ entityId, reasonCode }) =>
      buildReply(
        (await registry.execute('remove_encounter_entity', {
          entityId,
          reasonCode
        })) as z.infer<typeof encounterEntityRemovalSchema>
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
        hits: (await registry.execute('lookup_rules', { query })) as z.infer<typeof ruleHitSchema>[]
      })
  );

  server.registerTool(
    'get_compendium_entry',
    {
      description: 'Look up one pack-scoped compendium entry by exact id, name, or alias.',
      inputSchema: {
        kind: z.string().min(1),
        idOrName: z.string().min(1)
      },
      outputSchema: {
        entry: compendiumRecordSchema.nullable()
      }
    },
    async ({ kind, idOrName }) =>
      buildReply({
        entry: (await registry.execute('get_compendium_entry', {
          kind,
          idOrName
        })) as z.infer<typeof compendiumRecordSchema> | null
      })
  );

  server.registerTool(
    'search_compendium',
    {
      description: 'Search pack-scoped compendium entries by text and scalar facet filters.',
      inputSchema: {
        kind: z.string().min(1),
        query: z.string().min(1).optional(),
        filters: z
          .array(
            z.object({
              key: z.string().min(1),
              equals: z.union([z.string().min(1), z.number(), z.boolean()])
            })
          )
          .optional()
      },
      outputSchema: {
        records: z.array(compendiumRecordSchema)
      }
    },
    async ({ kind, query, filters }) =>
      buildReply({
        records: (await registry.execute('search_compendium', {
          kind,
          ...(query ? { query } : {}),
          ...(filters ? { filters } : {})
        })) as z.infer<typeof compendiumRecordSchema>[]
      })
  );

  server.registerTool(
    'get_related_compendium',
    {
      description: 'Traverse pack-scoped compendium relationships from a typed ref.',
      inputSchema: {
        ref: packScopedRefSchema,
        direction: z.enum(['outbound', 'reverse']).optional(),
        relationshipKinds: z.array(z.string().min(1)).optional(),
        targetKinds: z.array(z.string().min(1)).optional(),
        limit: z.number().int().positive().optional()
      },
      outputSchema: {
        related: z.array(relatedCompendiumSchema)
      }
    },
    async ({ ref, direction, relationshipKinds, targetKinds, limit }) =>
      buildReply({
        related: (await registry.execute('get_related_compendium', {
          ref,
          ...(direction ? { direction } : {}),
          ...(relationshipKinds ? { relationshipKinds } : {}),
          ...(targetKinds ? { targetKinds } : {}),
          ...(limit ? { limit } : {})
        })) as z.infer<typeof relatedCompendiumSchema>[]
      })
  );

  server.registerTool(
    'build_play_rules_bundle',
    {
      description: 'Assemble a bounded pack-scoped play bundle from a named recipe and focus refs.',
      inputSchema: {
        recipeId: z.string().min(1),
        focusRefs: z.array(packScopedRefSchema)
      },
      outputSchema: {
        bundle: playBundleSchema.nullable()
      }
    },
    async ({ recipeId, focusRefs }) =>
      buildReply({
        bundle: (await registry.execute('build_play_rules_bundle', {
          recipeId,
          focusRefs
        })) as z.infer<typeof playBundleSchema> | null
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
