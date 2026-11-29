import { z } from 'zod';
import { runtimeSubjectRefSchema } from '@storywarden/shared/domain';

// Progression records are the append-only log behind combat state. Each record kind has one
// payload schema, and the zod schemas below are the only source of the record types. Records are
// validated when they are appended and again when they are read back from storage, so a missing
// or mistyped field fails loudly instead of turning into `NaN` or `"undefined"` downstream.

const idSchema = z.string().min(1);

export const progressionScopeTypeSchema = z.enum([
  'session',
  'encounter',
  'combatant',
  'character'
]);

export type ProgressionScopeType = z.infer<typeof progressionScopeTypeSchema>;

const characterSubjectSchema = z.strictObject({
  kind: z.literal('character'),
  id: idSchema
});

export type CharacterSubject = z.infer<typeof characterSubjectSchema>;

const encounterPayloadSchema = z.strictObject({
  encounterId: idSchema
});

const combatantAddedPayloadSchema = z.strictObject({
  combatantId: idSchema,
  displayName: idSchema,
  subject: runtimeSubjectRefSchema,
  sideKey: idSchema.optional()
});

const combatantRemovedPayloadSchema = z.strictObject({
  combatantId: idSchema
});

const combatantsDetachedPayloadSchema = z.strictObject({
  combatantIds: z.array(idSchema).min(1),
  activeCombatantCleared: z.boolean()
});

const initiativeOrderSetPayloadSchema = z.strictObject({
  order: z
    .array(
      z.strictObject({
        combatantId: idSchema,
        rank: z.number(),
        score: z.number().optional(),
        tieBreaker: z.number().optional()
      })
    )
    .min(1)
});

const roundAdvancedPayloadSchema = z.strictObject({
  counterKey: idSchema,
  amount: z.number()
});

const combatTurnPayloadSchema = z.strictObject({
  combatantId: idSchema,
  turnNumber: z.number()
});

const actionSlotPayloadSchema = z.strictObject({
  encounterId: idSchema,
  combatantId: idSchema,
  slotKey: idSchema
});

const timeAdvancedPayloadSchema = z.strictObject({
  unit: idSchema,
  amount: z.number()
});

const travelPaceSetPayloadSchema = z.strictObject({
  travelStateId: idSchema,
  paceId: idSchema
});

const restStartedPayloadSchema = z.strictObject({
  restStateId: idSchema,
  restKindId: idSchema,
  subjects: z.array(characterSubjectSchema).min(1)
});

const restCompletedPayloadSchema = z.strictObject({
  restStateId: idSchema,
  restKindId: idSchema,
  elapsedUnit: idSchema,
  elapsedAmount: z.number(),
  interrupted: z.boolean(),
  subjects: z.array(characterSubjectSchema),
  completionRecoveries: z.array(idSchema)
});

const restInterruptedPayloadSchema = z.strictObject({
  restStateId: idSchema,
  restKindId: idSchema
});

// One record variant: the kind, the scope type that kind always uses, and its payload.
function progressionRecordVariant<
  const Kind extends string,
  const ScopeType extends ProgressionScopeType,
  Payload extends z.ZodType
>(kind: Kind, scopeType: ScopeType, payload: Payload) {
  return z.strictObject({
    scopeType: z.literal(scopeType),
    scopeId: idSchema,
    kind: z.literal(kind),
    payload
  });
}

// A progression record before it is committed: no id, sequence or origin metadata yet.
export const progressionRecordDraftSchema = z.discriminatedUnion('kind', [
  progressionRecordVariant('combat_started', 'encounter', encounterPayloadSchema),
  progressionRecordVariant('combat_ended', 'encounter', encounterPayloadSchema),
  progressionRecordVariant('combatant_added', 'encounter', combatantAddedPayloadSchema),
  progressionRecordVariant('combatant_removed', 'encounter', combatantRemovedPayloadSchema),
  progressionRecordVariant('combatants_detached', 'encounter', combatantsDetachedPayloadSchema),
  progressionRecordVariant('initiative_order_set', 'encounter', initiativeOrderSetPayloadSchema),
  progressionRecordVariant('round_advanced', 'encounter', roundAdvancedPayloadSchema),
  progressionRecordVariant('turn_started', 'encounter', combatTurnPayloadSchema),
  progressionRecordVariant('turn_ended', 'encounter', combatTurnPayloadSchema),
  progressionRecordVariant('action_slot_opened', 'combatant', actionSlotPayloadSchema),
  progressionRecordVariant('action_slot_consumed', 'combatant', actionSlotPayloadSchema),
  progressionRecordVariant('time_advanced', 'session', timeAdvancedPayloadSchema),
  progressionRecordVariant('travel_pace_set', 'session', travelPaceSetPayloadSchema),
  progressionRecordVariant('rest_started', 'session', restStartedPayloadSchema),
  progressionRecordVariant('rest_completed', 'session', restCompletedPayloadSchema),
  progressionRecordVariant('rest_interrupted', 'session', restInterruptedPayloadSchema)
]);

export type ProgressionRecordDraft = z.infer<typeof progressionRecordDraftSchema>;

export type ProgressionRecordKind = ProgressionRecordDraft['kind'];

export type ProgressionRecordDraftByKind = {
  [Draft in ProgressionRecordDraft as Draft['kind']]: Draft;
};

export type ProgressionPayloadByKind = {
  [Kind in ProgressionRecordKind]: ProgressionRecordDraftByKind[Kind]['payload'];
};

/** A combatant's roster fields, as `combatant_added` records them. */
export type CombatantProfile = ProgressionPayloadByKind['combatant_added'];

/** One combatant's place in an initiative order, as `initiative_order_set` records it. */
export type InitiativeOrderEntry =
  ProgressionPayloadByKind['initiative_order_set']['order'][number];

const progressionRecordMetadataSchema = z.strictObject({
  id: idSchema,
  sessionId: idSchema,
  sequence: z.number().int().positive(),
  originTurnId: idSchema,
  originPolicyVersionId: z.number().int(),
  createdAt: z.string()
});

export type ProgressionRecordMetadata = z.infer<typeof progressionRecordMetadataSchema>;

export type ProgressionRecordByKind = {
  [Kind in ProgressionRecordKind]: ProgressionRecordMetadata & ProgressionRecordDraftByKind[Kind];
};

export type ProgressionRecord = ProgressionRecordByKind[ProgressionRecordKind];

// The columns of one stored progression row, before its payload is checked against its kind.
const storedProgressionRowSchema = progressionRecordMetadataSchema.extend({
  scopeType: z.string(),
  scopeId: z.string(),
  kind: z.string(),
  payloadJson: z.string()
});

function parseJson(text: string, label: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch (error) {
    throw new Error(`${label} is not valid JSON`, { cause: error });
  }
}

function describeDraftKind(draft: unknown) {
  const kind = z.object({ kind: z.string() }).safeParse(draft);
  return kind.success ? `"${kind.data.kind}"` : 'without a kind';
}

export function parseProgressionRecordDrafts(drafts: readonly unknown[]): ProgressionRecordDraft[] {
  return drafts.map((draft, index) => {
    const result = progressionRecordDraftSchema.safeParse(draft);

    if (!result.success) {
      throw new Error(
        `Invalid progression record ${describeDraftKind(draft)} at batch index ${index}:\n${z.prettifyError(result.error)}`
      );
    }

    return result.data;
  });
}

export function parseStoredProgressionRecord(row: unknown): ProgressionRecord {
  const columns = storedProgressionRowSchema.safeParse(row);

  if (!columns.success) {
    throw new Error(`Invalid stored progression row:\n${z.prettifyError(columns.error)}`);
  }

  const { scopeType, scopeId, kind, payloadJson, ...metadata } = columns.data;
  const label = `Stored progression record ${metadata.id} (sequence ${metadata.sequence})`;
  const draft = progressionRecordDraftSchema.safeParse({
    scopeType,
    scopeId,
    kind,
    payload: parseJson(payloadJson, `${label} payload`)
  });

  if (!draft.success) {
    throw new Error(`${label} does not match its kind:\n${z.prettifyError(draft.error)}`);
  }

  return { ...metadata, ...draft.data };
}
