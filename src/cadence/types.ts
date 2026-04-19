import { z } from 'zod';
import type { EffectExpiryContext } from '../character-state/effect-state-service.js';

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
  .strict();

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

export type CadenceCommand =
  | {
      kind: 'start_combat';
      encounterId?: string;
      counterKey: string;
      combatants: Array<{
        combatantId: string;
        displayName: string;
        characterId?: string;
        sideKey?: string;
      }>;
      initiativeOrder: Array<{
        combatantId: string;
        rank: number;
        score?: number;
        tieBreaker?: number;
      }>;
      activeCombatantId: string;
    }
  | {
      kind: 'end_combat';
      encounterId: string;
    }
  | {
      kind: 'add_combatant';
      encounterId: string;
      combatantId: string;
      displayName: string;
      characterId?: string;
      sideKey?: string;
    }
  | {
      kind: 'remove_combatant';
      encounterId: string;
      combatantId: string;
    }
  | {
      kind: 'set_initiative_order';
      encounterId: string;
      order: Array<{
        combatantId: string;
        rank: number;
        score?: number;
        tieBreaker?: number;
      }>;
    }
  | {
      kind: 'advance_round';
      encounterId: string;
      counterKey: string;
      amount: number;
    }
  | {
      kind: 'start_combat_turn';
      encounterId: string;
      combatantId: string;
      turnNumber: number;
    }
  | {
      kind: 'end_combat_turn';
      encounterId: string;
      combatantId: string;
      turnNumber: number;
    }
  | {
      kind: 'consume_action_slot';
      encounterId: string;
      combatantId: string;
      slotKey: string;
    }
  | {
      kind: 'advance_time';
      unit: string;
      amount: number;
    }
  | {
      kind: 'set_travel_pace';
      travelStateId?: string;
      paceId: string;
    }
  | {
      kind: 'start_rest';
      restStateId?: string;
      restKindId: string;
      characterIds: string[];
    }
  | {
      kind: 'complete_rest';
      restStateId: string;
      elapsed: {
        unit: string;
        amount: number;
      };
      interrupted: boolean;
    }
  | {
      kind: 'interrupt_rest';
      restStateId: string;
    };
