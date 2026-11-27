import * as z from 'zod';
import { promiseTry } from '#shared/promise-try.js';
import { defineTool, type DefinedTool } from './define-tool.js';
import {
  characterSubjectRefInputSchema,
  nonEmptyStringInputSchema,
  runtimeSubjectRefInputSchema
} from './schemas.js';

const cadenceScopeTypeSchema = z.enum(['session', 'encounter', 'combatant', 'character']);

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
      scopeType: cadenceScopeTypeSchema,
      scopeId: z.string().min(1),
      unit: z.string().min(1),
      totalAmount: z.number().int().min(0)
    })
  ),
  counters: z.array(
    z.object({
      scopeType: cadenceScopeTypeSchema,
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
      scopeType: cadenceScopeTypeSchema,
      scopeId: z.string().min(1)
    })
  ),
  derivedContexts: z.array(z.record(z.string(), z.unknown()))
});

const initiativeOrderEntryInputSchema = z.object({
  combatantId: nonEmptyStringInputSchema,
  rank: z.number().int().min(1),
  score: z.number().int().optional(),
  tieBreaker: z.number().int().optional()
});

const combatTurnInputSchema = z.object({
  encounterId: nonEmptyStringInputSchema,
  combatantId: nonEmptyStringInputSchema,
  turnNumber: z.number().int().min(1)
});

/**
 * Each handler spreads its parsed input into a `CadenceCommand`. Parsed input carries no keys for
 * absent optional fields, so the command omits them instead of setting them to `undefined`.
 */
export const cadenceTools: readonly DefinedTool[] = [
  defineTool({
    name: 'get_cadence_state',
    description: 'Return the projected cadence state for the active session.',
    input: z.object({}),
    output: cadenceSnapshotSchema,
    handler: (_input, ctx) => promiseTry(() => ctx.cadenceService.getCadenceState())
  }),
  defineTool({
    name: 'start_combat',
    description: 'Start a combat encounter and project the initial initiative and slot state.',
    input: z.object({
      encounterId: nonEmptyStringInputSchema.optional(),
      counterKey: nonEmptyStringInputSchema,
      combatants: z.array(
        z.object({
          combatantId: nonEmptyStringInputSchema,
          displayName: nonEmptyStringInputSchema,
          subject: runtimeSubjectRefInputSchema,
          sideKey: nonEmptyStringInputSchema.optional()
        })
      ),
      initiativeOrder: z.array(initiativeOrderEntryInputSchema),
      activeCombatantId: nonEmptyStringInputSchema
    }),
    output: cadenceMutationResultSchema,
    handler: (input, ctx) => ctx.cadenceService.execute({ kind: 'start_combat', ...input })
  }),
  defineTool({
    name: 'end_combat',
    description: 'End an active combat encounter.',
    input: z.object({
      encounterId: nonEmptyStringInputSchema
    }),
    output: cadenceMutationResultSchema,
    handler: (input, ctx) => ctx.cadenceService.execute({ kind: 'end_combat', ...input })
  }),
  defineTool({
    name: 'add_combatant',
    description: 'Add a combatant to an active encounter.',
    input: z.object({
      encounterId: nonEmptyStringInputSchema,
      combatantId: nonEmptyStringInputSchema,
      displayName: nonEmptyStringInputSchema,
      subject: runtimeSubjectRefInputSchema,
      sideKey: nonEmptyStringInputSchema.optional()
    }),
    output: cadenceMutationResultSchema,
    handler: (input, ctx) => ctx.cadenceService.execute({ kind: 'add_combatant', ...input })
  }),
  defineTool({
    name: 'remove_combatant',
    description: 'Remove a combatant from an active encounter.',
    input: z.object({
      encounterId: nonEmptyStringInputSchema,
      combatantId: nonEmptyStringInputSchema
    }),
    output: cadenceMutationResultSchema,
    handler: (input, ctx) => ctx.cadenceService.execute({ kind: 'remove_combatant', ...input })
  }),
  defineTool({
    name: 'set_initiative_order',
    description: 'Replace the active initiative ordering for an encounter.',
    input: z.object({
      encounterId: nonEmptyStringInputSchema,
      order: z.array(initiativeOrderEntryInputSchema)
    }),
    output: cadenceMutationResultSchema,
    handler: (input, ctx) => ctx.cadenceService.execute({ kind: 'set_initiative_order', ...input })
  }),
  defineTool({
    name: 'advance_round',
    description: 'Advance the encounter counter used for combat rounds or similar cadence.',
    input: z.object({
      encounterId: nonEmptyStringInputSchema,
      counterKey: nonEmptyStringInputSchema,
      amount: z.number().int().positive()
    }),
    output: cadenceMutationResultSchema,
    handler: (input, ctx) => ctx.cadenceService.execute({ kind: 'advance_round', ...input })
  }),
  defineTool({
    name: 'start_combat_turn',
    description: 'Start a combat turn for the specified combatant.',
    input: combatTurnInputSchema,
    output: cadenceMutationResultSchema,
    handler: (input, ctx) => ctx.cadenceService.execute({ kind: 'start_combat_turn', ...input })
  }),
  defineTool({
    name: 'end_combat_turn',
    description: 'End a combat turn for the specified combatant.',
    input: combatTurnInputSchema,
    output: cadenceMutationResultSchema,
    handler: (input, ctx) => ctx.cadenceService.execute({ kind: 'end_combat_turn', ...input })
  }),
  defineTool({
    name: 'consume_action_slot',
    description: 'Consume an open action slot for a combatant.',
    input: z.object({
      encounterId: nonEmptyStringInputSchema,
      combatantId: nonEmptyStringInputSchema,
      slotKey: nonEmptyStringInputSchema
    }),
    output: cadenceMutationResultSchema,
    handler: (input, ctx) => ctx.cadenceService.execute({ kind: 'consume_action_slot', ...input })
  }),
  defineTool({
    name: 'advance_time',
    description: 'Advance elapsed time for the active session.',
    input: z.object({
      unit: nonEmptyStringInputSchema,
      amount: z.number().int().positive()
    }),
    output: cadenceMutationResultSchema,
    handler: (input, ctx) => ctx.cadenceService.execute({ kind: 'advance_time', ...input })
  }),
  defineTool({
    name: 'set_travel_pace',
    description: 'Set or replace the active travel pace projection.',
    input: z.object({
      travelStateId: nonEmptyStringInputSchema.optional(),
      paceId: nonEmptyStringInputSchema
    }),
    output: cadenceMutationResultSchema,
    handler: (input, ctx) => ctx.cadenceService.execute({ kind: 'set_travel_pace', ...input })
  }),
  defineTool({
    name: 'start_rest',
    description: 'Start a rest window for one or more characters.',
    input: z.object({
      restStateId: nonEmptyStringInputSchema.optional(),
      restKindId: nonEmptyStringInputSchema,
      subjects: z.array(characterSubjectRefInputSchema).min(1)
    }),
    output: cadenceMutationResultSchema,
    handler: (input, ctx) => ctx.cadenceService.execute({ kind: 'start_rest', ...input })
  }),
  defineTool({
    name: 'complete_rest',
    description: 'Complete the active rest window and apply configured recoveries.',
    input: z.object({
      restStateId: nonEmptyStringInputSchema,
      elapsed: z.object({
        unit: nonEmptyStringInputSchema,
        amount: z.number().int().positive()
      }),
      interrupted: z.boolean()
    }),
    output: cadenceMutationResultSchema,
    handler: (input, ctx) => ctx.cadenceService.execute({ kind: 'complete_rest', ...input })
  }),
  defineTool({
    name: 'interrupt_rest',
    description: 'Interrupt the active rest window without applying recoveries.',
    input: z.object({
      restStateId: nonEmptyStringInputSchema
    }),
    output: cadenceMutationResultSchema,
    handler: (input, ctx) => ctx.cadenceService.execute({ kind: 'interrupt_rest', ...input })
  })
];
