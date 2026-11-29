import { Injectable } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import * as z from 'zod';
import type { SessionContext } from '@storywarden/shared/domain';
import { AddCombatantCommand } from '../../application/commands/add-combatant.command';
import { AdvanceRoundCommand } from '../../application/commands/advance-round.command';
import { AdvanceTimeCommand } from '../../application/commands/advance-time.command';
import { CompleteRestCommand } from '../../application/commands/complete-rest.command';
import { ConsumeActionSlotCommand } from '../../application/commands/consume-action-slot.command';
import { EndCombatCommand } from '../../application/commands/end-combat.command';
import { EndCombatTurnCommand } from '../../application/commands/end-combat-turn.command';
import { InterruptRestCommand } from '../../application/commands/interrupt-rest.command';
import { RemoveCombatantCommand } from '../../application/commands/remove-combatant.command';
import { SetInitiativeOrderCommand } from '../../application/commands/set-initiative-order.command';
import { SetTravelPaceCommand } from '../../application/commands/set-travel-pace.command';
import { StartCombatCommand } from '../../application/commands/start-combat.command';
import { StartCombatTurnCommand } from '../../application/commands/start-combat-turn.command';
import { StartRestCommand } from '../../application/commands/start-rest.command';
import { GetCombatStateQuery } from '../../application/queries/get-combat-state.query';
import {
  characterSubjectRefInputSchema,
  nonEmptyStringInputSchema,
  runtimeSubjectRefInputSchema,
  Tool
} from '@storywarden/core/mcp';

const combatScopeTypeSchema = z.enum(['session', 'encounter', 'combatant', 'character']);

const combatSnapshotSchema = z.object({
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
      scopeType: combatScopeTypeSchema,
      scopeId: z.string().min(1),
      unit: z.string().min(1),
      totalAmount: z.number().int().min(0)
    })
  ),
  counters: z.array(
    z.object({
      scopeType: combatScopeTypeSchema,
      scopeId: z.string().min(1),
      counterKey: z.string().min(1),
      value: z.number().int().min(0)
    })
  )
});

const combatMutationResultSchema = z.object({
  ok: z.literal(true),
  cadence: combatSnapshotSchema,
  committedRecords: z.array(
    z.object({
      id: z.string().min(1),
      kind: z.string().min(1),
      scopeType: combatScopeTypeSchema,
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

const getCombatStateInput = z.object({});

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
 * The tools for the session's combat state: combat, initiative, time, travel and rest. Each
 * mutating tool dispatches one command with its parsed input as the request, and
 * `get_cadence_state` asks `GetCombatStateQuery`. Parsed input carries no keys for absent optional
 * fields, so the request omits them instead of setting them to `undefined`.
 */
@Injectable()
export class CombatTools {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus
  ) {}

  @Tool({
    name: 'get_cadence_state',
    description: 'Return the projected cadence state for the active session.',
    input: getCombatStateInput,
    output: combatSnapshotSchema,
    readOnly: true
  })
  getCombatState(
    _input: z.output<typeof getCombatStateInput>,
    session: SessionContext
  ): Promise<z.output<typeof combatSnapshotSchema>> {
    return this.queryBus.execute(new GetCombatStateQuery(session));
  }

  @Tool({
    name: 'start_combat',
    description: 'Start a combat encounter and project the initial initiative and slot state.',
    input: startCombatInput,
    output: combatMutationResultSchema
  })
  startCombat(
    input: z.output<typeof startCombatInput>,
    session: SessionContext
  ): Promise<z.output<typeof combatMutationResultSchema>> {
    return this.commandBus.execute(new StartCombatCommand(session, input));
  }

  @Tool({
    name: 'end_combat',
    description: 'End an active combat encounter.',
    input: endCombatInput,
    output: combatMutationResultSchema
  })
  endCombat(
    input: z.output<typeof endCombatInput>,
    session: SessionContext
  ): Promise<z.output<typeof combatMutationResultSchema>> {
    return this.commandBus.execute(new EndCombatCommand(session, input));
  }

  @Tool({
    name: 'add_combatant',
    description: 'Add a combatant to an active encounter.',
    input: addCombatantInput,
    output: combatMutationResultSchema
  })
  addCombatant(
    input: z.output<typeof addCombatantInput>,
    session: SessionContext
  ): Promise<z.output<typeof combatMutationResultSchema>> {
    return this.commandBus.execute(new AddCombatantCommand(session, input));
  }

  @Tool({
    name: 'remove_combatant',
    description: 'Remove a combatant from an active encounter.',
    input: removeCombatantInput,
    output: combatMutationResultSchema
  })
  removeCombatant(
    input: z.output<typeof removeCombatantInput>,
    session: SessionContext
  ): Promise<z.output<typeof combatMutationResultSchema>> {
    return this.commandBus.execute(new RemoveCombatantCommand(session, input));
  }

  @Tool({
    name: 'set_initiative_order',
    description: 'Replace the active initiative ordering for an encounter.',
    input: setInitiativeOrderInput,
    output: combatMutationResultSchema
  })
  setInitiativeOrder(
    input: z.output<typeof setInitiativeOrderInput>,
    session: SessionContext
  ): Promise<z.output<typeof combatMutationResultSchema>> {
    return this.commandBus.execute(new SetInitiativeOrderCommand(session, input));
  }

  @Tool({
    name: 'advance_round',
    description: 'Advance the encounter counter used for combat rounds or similar cadence.',
    input: advanceRoundInput,
    output: combatMutationResultSchema
  })
  advanceRound(
    input: z.output<typeof advanceRoundInput>,
    session: SessionContext
  ): Promise<z.output<typeof combatMutationResultSchema>> {
    return this.commandBus.execute(new AdvanceRoundCommand(session, input));
  }

  @Tool({
    name: 'start_combat_turn',
    description: 'Start a combat turn for the specified combatant.',
    input: combatTurnInputSchema,
    output: combatMutationResultSchema
  })
  startCombatTurn(
    input: z.output<typeof combatTurnInputSchema>,
    session: SessionContext
  ): Promise<z.output<typeof combatMutationResultSchema>> {
    return this.commandBus.execute(new StartCombatTurnCommand(session, input));
  }

  @Tool({
    name: 'end_combat_turn',
    description: 'End a combat turn for the specified combatant.',
    input: combatTurnInputSchema,
    output: combatMutationResultSchema
  })
  endCombatTurn(
    input: z.output<typeof combatTurnInputSchema>,
    session: SessionContext
  ): Promise<z.output<typeof combatMutationResultSchema>> {
    return this.commandBus.execute(new EndCombatTurnCommand(session, input));
  }

  @Tool({
    name: 'consume_action_slot',
    description: 'Consume an open action slot for a combatant.',
    input: consumeActionSlotInput,
    output: combatMutationResultSchema
  })
  consumeActionSlot(
    input: z.output<typeof consumeActionSlotInput>,
    session: SessionContext
  ): Promise<z.output<typeof combatMutationResultSchema>> {
    return this.commandBus.execute(new ConsumeActionSlotCommand(session, input));
  }

  @Tool({
    name: 'advance_time',
    description: 'Advance elapsed time for the active session.',
    input: advanceTimeInput,
    output: combatMutationResultSchema
  })
  advanceTime(
    input: z.output<typeof advanceTimeInput>,
    session: SessionContext
  ): Promise<z.output<typeof combatMutationResultSchema>> {
    return this.commandBus.execute(new AdvanceTimeCommand(session, input));
  }

  @Tool({
    name: 'set_travel_pace',
    description: 'Set or replace the active travel pace projection.',
    input: setTravelPaceInput,
    output: combatMutationResultSchema
  })
  setTravelPace(
    input: z.output<typeof setTravelPaceInput>,
    session: SessionContext
  ): Promise<z.output<typeof combatMutationResultSchema>> {
    return this.commandBus.execute(new SetTravelPaceCommand(session, input));
  }

  @Tool({
    name: 'start_rest',
    description: 'Start a rest window for one or more characters.',
    input: startRestInput,
    output: combatMutationResultSchema
  })
  startRest(
    input: z.output<typeof startRestInput>,
    session: SessionContext
  ): Promise<z.output<typeof combatMutationResultSchema>> {
    return this.commandBus.execute(new StartRestCommand(session, input));
  }

  @Tool({
    name: 'complete_rest',
    description: 'Complete the active rest window and apply configured recoveries.',
    input: completeRestInput,
    output: combatMutationResultSchema
  })
  completeRest(
    input: z.output<typeof completeRestInput>,
    session: SessionContext
  ): Promise<z.output<typeof combatMutationResultSchema>> {
    return this.commandBus.execute(new CompleteRestCommand(session, input));
  }

  @Tool({
    name: 'interrupt_rest',
    description: 'Interrupt the active rest window without applying recoveries.',
    input: interruptRestInput,
    output: combatMutationResultSchema
  })
  interruptRest(
    input: z.output<typeof interruptRestInput>,
    session: SessionContext
  ): Promise<z.output<typeof combatMutationResultSchema>> {
    return this.commandBus.execute(new InterruptRestCommand(session, input));
  }
}
