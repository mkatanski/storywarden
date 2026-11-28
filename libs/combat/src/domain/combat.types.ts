import { z } from 'zod';
import type { EffectExpiryContext } from '@storywarden/characters';
import { runtimeSubjectRefSchema } from '@storywarden/shared/domain';
import type { ProgressionRecordKind, ProgressionScopeType } from './progression-record.types';
import type { CombatSnapshotReadModel } from './read-models/combat-snapshot.read-model';

export type {
  ProgressionRecord,
  ProgressionRecordKind,
  ProgressionScopeType
} from './progression-record.types';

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
        code: 'custom',
        path: ['profileId'],
        message: 'profileId is required when initiative.mode=profile'
      });
    }

    if (input.mode === 'manual' && input.profileId) {
      ctx.addIssue({
        code: 'custom',
        path: ['profileId'],
        message: 'profileId is only valid when initiative.mode=profile'
      });
    }
  });

const counterDefinitionSchema = z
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

export const combatDefinitionsDocumentSchema = z
  .object({
    initiative: initiativeDefinitionSchema.optional(),
    counters: z.array(counterDefinitionSchema).default([]),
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
            code: 'custom',
            path: [collectionName, index, 'id'],
            message: `duplicate cadence id "${item.id}" first seen at ${collectionName}[${firstIndex}].id`
          });
          return;
        }

        firstSeen.set(item.id, index);
      });
    }
  });

export type CombatDefinitionsDocument = z.infer<typeof combatDefinitionsDocumentSchema>;

export type CombatDerivedContext =
  | EffectExpiryContext
  | {
      kind: 'recovery_completed';
      recoveryId: string;
    };

export type CombatMutationResult = {
  ok: true;
  cadence: CombatSnapshotReadModel;
  committedRecords: Array<{
    id: string;
    kind: ProgressionRecordKind;
    scopeType: ProgressionScopeType;
    scopeId: string;
  }>;
  derivedContexts: CombatDerivedContext[];
};

const rosterCombatantSchema = z
  .object({
    combatantId: definitionIdSchema,
    displayName: definitionIdSchema,
    subject: runtimeSubjectRefSchema,
    sideKey: definitionIdSchema.optional()
  })
  .strict();

const restSubjectSchema = z
  .object({
    kind: z.literal('character'),
    id: definitionIdSchema
  })
  .strict();

const initiativeOrderEntrySchema = z
  .object({
    combatantId: definitionIdSchema,
    rank: z.number(),
    score: z.number().optional(),
    tieBreaker: z.number().optional()
  })
  .strict();

export const combatCommandSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('start_combat'),
      encounterId: definitionIdSchema.optional(),
      counterKey: definitionIdSchema,
      combatants: z.array(rosterCombatantSchema).min(1),
      initiativeOrder: z.array(initiativeOrderEntrySchema).min(1),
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
      order: z.array(initiativeOrderEntrySchema).min(1)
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
      subjects: z.array(restSubjectSchema).min(1)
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

/**
 * One combat command as data, by its `kind`: the shape of a module's `cadence` examples, and of the
 * input of each combat tool, whose fields its command class carries as its request.
 */
export type CombatCommand = z.infer<typeof combatCommandSchema>;

type CombatRequestOf<Kind extends CombatCommand['kind']> = Omit<
  Extract<CombatCommand, { kind: Kind }>,
  'kind'
>;

export type StartCombatRequest = CombatRequestOf<'start_combat'>;
export type EndCombatRequest = CombatRequestOf<'end_combat'>;
export type AddCombatantRequest = CombatRequestOf<'add_combatant'>;
export type RemoveCombatantRequest = CombatRequestOf<'remove_combatant'>;
export type SetInitiativeOrderRequest = CombatRequestOf<'set_initiative_order'>;
export type AdvanceRoundRequest = CombatRequestOf<'advance_round'>;
/** Starts or ends the combatant's turn, the request of both turn commands. */
export type CombatTurnRequest = CombatRequestOf<'start_combat_turn'>;
export type ConsumeActionSlotRequest = CombatRequestOf<'consume_action_slot'>;
export type AdvanceTimeRequest = CombatRequestOf<'advance_time'>;
export type SetTravelPaceRequest = CombatRequestOf<'set_travel_pace'>;
export type StartRestRequest = CombatRequestOf<'start_rest'>;
export type CompleteRestRequest = CombatRequestOf<'complete_rest'>;
export type InterruptRestRequest = CombatRequestOf<'interrupt_rest'>;
