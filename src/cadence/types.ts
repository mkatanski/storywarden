import { z } from 'zod';
import type { EffectExpiryContext } from '../character-state/effect-state-service.js';
import type { RuntimeSubjectRef } from '../runtime-subjects/types.js';
import { runtimeSubjectRefSchema } from '../runtime-subjects/types.js';

const definitionIdSchema = z.string().trim().min(1);

const initiativeDefinitionSchema = z
  .object({
    mode: z.enum(['manual', 'profile']),
    profileId: definitionIdSchema.optional(),
    ties: z.enum(['stable', 'manual']).default('stable')
  })
  .strict()
  .superRefine((input, ctx) => {
    if (input.mode === 'profile' && !input.profileId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['profileId'],
        message: 'profileId is required when initiative.mode=profile'
      });
    }

    if (input.mode === 'manual' && input.profileId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['profileId'],
        message: 'profileId is only valid when initiative.mode=profile'
      });
    }
  });

const cadenceCounterDefinitionSchema = z
  .object({
    id: definitionIdSchema
  })
  .strict();

const actionSlotDefinitionSchema = z
  .object({
    id: definitionIdSchema,
    refreshOn: z.array(z.enum(['combat_started', 'turn_started', 'round_advanced'])).min(1)
  })
  .strict();

const travelPaceDefinitionSchema = z
  .object({
    id: definitionIdSchema
  })
  .strict();

const restKindDefinitionSchema = z
  .object({
    id: definitionIdSchema,
    completionRecoveries: z.array(definitionIdSchema).default([])
  })
  .strict();

export const cadenceDefinitionsDocumentSchema = z
  .object({
    initiative: initiativeDefinitionSchema.optional(),
    counters: z.array(cadenceCounterDefinitionSchema).default([]),
    actionSlots: z.array(actionSlotDefinitionSchema).default([]),
    travelPaces: z.array(travelPaceDefinitionSchema).default([]),
    restKinds: z.array(restKindDefinitionSchema).default([])
  })
  .strict()
  .superRefine((document, ctx) => {
    const collections = [
      ['counters', document.counters],
      ['actionSlots', document.actionSlots],
      ['travelPaces', document.travelPaces],
      ['restKinds', document.restKinds]
    ] as const;

    for (const [collectionName, items] of collections) {
      const firstSeen = new Map<string, number>();

      items.forEach((item, index) => {
        const firstIndex = firstSeen.get(item.id);

        if (firstIndex !== undefined) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [collectionName, index, 'id'],
            message: `duplicate cadence id "${item.id}" first seen at ${collectionName}[${firstIndex}].id`
          });
          return;
        }

        firstSeen.set(item.id, index);
      });
    }
  });

export type CadenceDefinitionsDocument = z.infer<typeof cadenceDefinitionsDocumentSchema>;
export type ProgressionScopeType = 'session' | 'encounter' | 'combatant' | 'character';
export type ProgressionRecordKind =
  | 'combat_started'
  | 'combat_ended'
  | 'combatant_added'
  | 'combatant_removed'
  | 'initiative_order_set'
  | 'round_advanced'
  | 'turn_started'
  | 'turn_ended'
  | 'action_slot_opened'
  | 'action_slot_consumed'
  | 'time_advanced'
  | 'travel_pace_set'
  | 'rest_started'
  | 'rest_completed'
  | 'rest_interrupted';

export type ProgressionRecord = {
  id: string;
  sessionId: string;
  sequence: number;
  scopeType: ProgressionScopeType;
  scopeId: string;
  kind: ProgressionRecordKind;
  payload: Record<string, unknown>;
  originTurnId: string;
  originPolicyVersionId: number;
  createdAt: string;
};

export type CadenceSnapshot = {
  activeEncounter: null | {
    encounterId: string;
    activeCombatantId: string | null;
    activeTurnNumber: number;
    primaryCounter:
      | {
          counterKey: string;
          value: number | null;
        }
      | null;
    combatants: Array<{
      combatantId: string;
      subject: RuntimeSubjectRef;
      displayName: string;
      sideKey?: string;
      initiativeRank?: number;
      initiativeScore?: number;
      participationStatus: string;
    }>;
    activeCombatantSlots: Array<{
      slotKey: string;
      state: 'open' | 'consumed' | 'unavailable';
    }>;
  };
  activeTravel: null | {
    paceId: string;
  };
  activeRest: null | {
    restKindId: string;
    status: 'in_progress' | 'completed' | 'interrupted';
  };
  elapsed: Array<{
    scopeType: ProgressionScopeType;
    scopeId: string;
    unit: string;
    totalAmount: number;
  }>;
  counters: Array<{
    scopeType: ProgressionScopeType;
    scopeId: string;
    counterKey: string;
    value: number;
  }>;
};

export type CadenceDerivedContext =
  | EffectExpiryContext
  | {
      kind: 'recovery_completed';
      recoveryId: string;
    };

export type CadenceMutationResult = {
  ok: true;
  cadence: CadenceSnapshot;
  committedRecords: Array<{
    id: string;
    kind: ProgressionRecordKind;
    scopeType: ProgressionScopeType;
    scopeId: string;
  }>;
  derivedContexts: CadenceDerivedContext[];
};

const cadenceCombatantSchema = z
  .object({
    combatantId: definitionIdSchema,
    displayName: definitionIdSchema,
    subject: runtimeSubjectRefSchema,
    sideKey: definitionIdSchema.optional()
  })
  .strict();

const cadenceRestSubjectSchema = z
  .object({
    kind: z.literal('character'),
    id: definitionIdSchema
  })
  .strict();

const cadenceInitiativeOrderEntrySchema = z
  .object({
    combatantId: definitionIdSchema,
    rank: z.number(),
    score: z.number().optional(),
    tieBreaker: z.number().optional()
  })
  .strict();

export const cadenceCommandSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('start_combat'),
      encounterId: definitionIdSchema.optional(),
      counterKey: definitionIdSchema,
      combatants: z.array(cadenceCombatantSchema).min(1),
      initiativeOrder: z.array(cadenceInitiativeOrderEntrySchema).min(1),
      activeCombatantId: definitionIdSchema
    })
    .strict(),
  z
    .object({
      kind: z.literal('end_combat'),
      encounterId: definitionIdSchema
    })
    .strict(),
  z
    .object({
      kind: z.literal('add_combatant'),
      encounterId: definitionIdSchema,
      combatantId: definitionIdSchema,
      displayName: definitionIdSchema,
      subject: runtimeSubjectRefSchema,
      sideKey: definitionIdSchema.optional()
    })
    .strict(),
  z
    .object({
      kind: z.literal('remove_combatant'),
      encounterId: definitionIdSchema,
      combatantId: definitionIdSchema
    })
    .strict(),
  z
    .object({
      kind: z.literal('set_initiative_order'),
      encounterId: definitionIdSchema,
      order: z.array(cadenceInitiativeOrderEntrySchema).min(1)
    })
    .strict(),
  z
    .object({
      kind: z.literal('advance_round'),
      encounterId: definitionIdSchema,
      counterKey: definitionIdSchema,
      amount: z.number()
    })
    .strict(),
  z
    .object({
      kind: z.literal('start_combat_turn'),
      encounterId: definitionIdSchema,
      combatantId: definitionIdSchema,
      turnNumber: z.number()
    })
    .strict(),
  z
    .object({
      kind: z.literal('end_combat_turn'),
      encounterId: definitionIdSchema,
      combatantId: definitionIdSchema,
      turnNumber: z.number()
    })
    .strict(),
  z
    .object({
      kind: z.literal('consume_action_slot'),
      encounterId: definitionIdSchema,
      combatantId: definitionIdSchema,
      slotKey: definitionIdSchema
    })
    .strict(),
  z
    .object({
      kind: z.literal('advance_time'),
      unit: definitionIdSchema,
      amount: z.number()
    })
    .strict(),
  z
    .object({
      kind: z.literal('set_travel_pace'),
      travelStateId: definitionIdSchema.optional(),
      paceId: definitionIdSchema
    })
    .strict(),
  z
    .object({
      kind: z.literal('start_rest'),
      restStateId: definitionIdSchema.optional(),
      restKindId: definitionIdSchema,
      subjects: z.array(cadenceRestSubjectSchema).min(1)
    })
    .strict(),
  z
    .object({
      kind: z.literal('complete_rest'),
      restStateId: definitionIdSchema,
      elapsed: z
        .object({
          unit: definitionIdSchema,
          amount: z.number()
        })
        .strict(),
      interrupted: z.boolean()
    })
    .strict(),
  z
    .object({
      kind: z.literal('interrupt_rest'),
      restStateId: definitionIdSchema
    })
    .strict()
]);

export type CadenceCommand = z.infer<typeof cadenceCommandSchema>;
