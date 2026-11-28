import * as z from 'zod';
import { promiseTry } from '#shared/promise-try.js';
import type { CadenceService } from '#domains/cadence/index.js';
import {
  characterSubjectRefInputSchema,
  nonEmptyStringInputSchema,
  runtimeSubjectRefInputSchema
} from './schemas.js';
import { Tool } from './tool-decorator.js';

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

const getCadenceStateInput = z.object({});

const startCombatInput = z.object({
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
});

const endCombatInput = z.object({
  encounterId: nonEmptyStringInputSchema
});

const addCombatantInput = z.object({
  encounterId: nonEmptyStringInputSchema,
  combatantId: nonEmptyStringInputSchema,
  displayName: nonEmptyStringInputSchema,
  subject: runtimeSubjectRefInputSchema,
  sideKey: nonEmptyStringInputSchema.optional()
});

const removeCombatantInput = z.object({
  encounterId: nonEmptyStringInputSchema,
  combatantId: nonEmptyStringInputSchema
});

const setInitiativeOrderInput = z.object({
  encounterId: nonEmptyStringInputSchema,
  order: z.array(initiativeOrderEntryInputSchema)
});

const advanceRoundInput = z.object({
  encounterId: nonEmptyStringInputSchema,
  counterKey: nonEmptyStringInputSchema,
  amount: z.number().int().positive()
});

const consumeActionSlotInput = z.object({
  encounterId: nonEmptyStringInputSchema,
  combatantId: nonEmptyStringInputSchema,
  slotKey: nonEmptyStringInputSchema
});

const advanceTimeInput = z.object({
  unit: nonEmptyStringInputSchema,
  amount: z.number().int().positive()
});

const setTravelPaceInput = z.object({
  travelStateId: nonEmptyStringInputSchema.optional(),
  paceId: nonEmptyStringInputSchema
});

const startRestInput = z.object({
  restStateId: nonEmptyStringInputSchema.optional(),
  restKindId: nonEmptyStringInputSchema,
  subjects: z.array(characterSubjectRefInputSchema).min(1)
});

const completeRestInput = z.object({
  restStateId: nonEmptyStringInputSchema,
  elapsed: z.object({
    unit: nonEmptyStringInputSchema,
    amount: z.number().int().positive()
  }),
  interrupted: z.boolean()
});

const interruptRestInput = z.object({
  restStateId: nonEmptyStringInputSchema
});

/**
 * The tools for the session's cadence: combat, initiative, time, travel and rest. Each mutating
 * tool spreads its parsed input into one `CadenceCommand`. Parsed input carries no keys for absent
 * optional fields, so the command omits them instead of setting them to `undefined`.
 */
export class CadenceTools {
  constructor(
    private readonly cadenceService: Pick<CadenceService, 'getCadenceState' | 'execute'>
  ) {}

  @Tool({
    name: 'get_cadence_state',
    description: 'Return the projected cadence state for the active session.',
    input: getCadenceStateInput,
    output: cadenceSnapshotSchema
  })
  getCadenceState(): Promise<z.output<typeof cadenceSnapshotSchema>> {
    return promiseTry(() => this.cadenceService.getCadenceState());
  }

  @Tool({
    name: 'start_combat',
    description: 'Start a combat encounter and project the initial initiative and slot state.',
    input: startCombatInput,
    output: cadenceMutationResultSchema
  })
  startCombat(
    input: z.output<typeof startCombatInput>
  ): Promise<z.output<typeof cadenceMutationResultSchema>> {
    return this.cadenceService.execute({ kind: 'start_combat', ...input });
  }

  @Tool({
    name: 'end_combat',
    description: 'End an active combat encounter.',
    input: endCombatInput,
    output: cadenceMutationResultSchema
  })
  endCombat(
    input: z.output<typeof endCombatInput>
  ): Promise<z.output<typeof cadenceMutationResultSchema>> {
    return this.cadenceService.execute({ kind: 'end_combat', ...input });
  }

  @Tool({
    name: 'add_combatant',
    description: 'Add a combatant to an active encounter.',
    input: addCombatantInput,
    output: cadenceMutationResultSchema
  })
  addCombatant(
    input: z.output<typeof addCombatantInput>
  ): Promise<z.output<typeof cadenceMutationResultSchema>> {
    return this.cadenceService.execute({ kind: 'add_combatant', ...input });
  }

  @Tool({
    name: 'remove_combatant',
    description: 'Remove a combatant from an active encounter.',
    input: removeCombatantInput,
    output: cadenceMutationResultSchema
  })
  removeCombatant(
    input: z.output<typeof removeCombatantInput>
  ): Promise<z.output<typeof cadenceMutationResultSchema>> {
    return this.cadenceService.execute({ kind: 'remove_combatant', ...input });
  }

  @Tool({
    name: 'set_initiative_order',
    description: 'Replace the active initiative ordering for an encounter.',
    input: setInitiativeOrderInput,
    output: cadenceMutationResultSchema
  })
  setInitiativeOrder(
    input: z.output<typeof setInitiativeOrderInput>
  ): Promise<z.output<typeof cadenceMutationResultSchema>> {
    return this.cadenceService.execute({ kind: 'set_initiative_order', ...input });
  }

  @Tool({
    name: 'advance_round',
    description: 'Advance the encounter counter used for combat rounds or similar cadence.',
    input: advanceRoundInput,
    output: cadenceMutationResultSchema
  })
  advanceRound(
    input: z.output<typeof advanceRoundInput>
  ): Promise<z.output<typeof cadenceMutationResultSchema>> {
    return this.cadenceService.execute({ kind: 'advance_round', ...input });
  }

  @Tool({
    name: 'start_combat_turn',
    description: 'Start a combat turn for the specified combatant.',
    input: combatTurnInputSchema,
    output: cadenceMutationResultSchema
  })
  startCombatTurn(
    input: z.output<typeof combatTurnInputSchema>
  ): Promise<z.output<typeof cadenceMutationResultSchema>> {
    return this.cadenceService.execute({ kind: 'start_combat_turn', ...input });
  }

  @Tool({
    name: 'end_combat_turn',
    description: 'End a combat turn for the specified combatant.',
    input: combatTurnInputSchema,
    output: cadenceMutationResultSchema
  })
  endCombatTurn(
    input: z.output<typeof combatTurnInputSchema>
  ): Promise<z.output<typeof cadenceMutationResultSchema>> {
    return this.cadenceService.execute({ kind: 'end_combat_turn', ...input });
  }

  @Tool({
    name: 'consume_action_slot',
    description: 'Consume an open action slot for a combatant.',
    input: consumeActionSlotInput,
    output: cadenceMutationResultSchema
  })
  consumeActionSlot(
    input: z.output<typeof consumeActionSlotInput>
  ): Promise<z.output<typeof cadenceMutationResultSchema>> {
    return this.cadenceService.execute({ kind: 'consume_action_slot', ...input });
  }

  @Tool({
    name: 'advance_time',
    description: 'Advance elapsed time for the active session.',
    input: advanceTimeInput,
    output: cadenceMutationResultSchema
  })
  advanceTime(
    input: z.output<typeof advanceTimeInput>
  ): Promise<z.output<typeof cadenceMutationResultSchema>> {
    return this.cadenceService.execute({ kind: 'advance_time', ...input });
  }

  @Tool({
    name: 'set_travel_pace',
    description: 'Set or replace the active travel pace projection.',
    input: setTravelPaceInput,
    output: cadenceMutationResultSchema
  })
  setTravelPace(
    input: z.output<typeof setTravelPaceInput>
  ): Promise<z.output<typeof cadenceMutationResultSchema>> {
    return this.cadenceService.execute({ kind: 'set_travel_pace', ...input });
  }

  @Tool({
    name: 'start_rest',
    description: 'Start a rest window for one or more characters.',
    input: startRestInput,
    output: cadenceMutationResultSchema
  })
  startRest(
    input: z.output<typeof startRestInput>
  ): Promise<z.output<typeof cadenceMutationResultSchema>> {
    return this.cadenceService.execute({ kind: 'start_rest', ...input });
  }

  @Tool({
    name: 'complete_rest',
    description: 'Complete the active rest window and apply configured recoveries.',
    input: completeRestInput,
    output: cadenceMutationResultSchema
  })
  completeRest(
    input: z.output<typeof completeRestInput>
  ): Promise<z.output<typeof cadenceMutationResultSchema>> {
    return this.cadenceService.execute({ kind: 'complete_rest', ...input });
  }

  @Tool({
    name: 'interrupt_rest',
    description: 'Interrupt the active rest window without applying recoveries.',
    input: interruptRestInput,
    output: cadenceMutationResultSchema
  })
  interruptRest(
    input: z.output<typeof interruptRestInput>
  ): Promise<z.output<typeof cadenceMutationResultSchema>> {
    return this.cadenceService.execute({ kind: 'interrupt_rest', ...input });
  }
}
