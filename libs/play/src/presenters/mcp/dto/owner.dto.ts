import * as z from 'zod';
import { campaignPolicySchema } from '@storywarden/campaigns';
import { visibilitySchema } from '@storywarden/shared/domain';

/** A structured explanation the GM recorded for a turn, as the owner audit lists it. */
const ownerAuditExplanationSchema = z.object({
  explanationRef: z.string().min(1),
  eventId: z.number().int(),
  turnId: z.string().min(1),
  policyVersionId: z.number().int(),
  stateIds: z.array(z.string()),
  visibility: visibilitySchema,
  decisionKind: z.string().min(1),
  summary: z.string(),
  outcomeEventId: z.number().int().nullable(),
  createdAt: z.string()
});

/**
 * A hidden event that no explanation covers, such as a hidden roll, a policy change or an implicit
 * turn opened; `turnId` is null for an event of no turn.
 */
const ownerAuditEventSchema = z.object({
  eventId: z.number().int(),
  kind: z.string().min(1),
  payload: z.unknown(),
  visibility: visibilitySchema,
  turnId: z.string().nullable(),
  policyVersionId: z.number().int().nullable(),
  createdAt: z.string().nullable().optional()
});

/** One entry of the owner audit: a structured explanation, or a hidden event without one. */
export const ownerAuditItemSchema = z.union([ownerAuditExplanationSchema, ownerAuditEventSchema]);

/**
 * One turn's explanation: the turn, the policy version it ran under next to the active one, and
 * its owner audit, newest first.
 */
export const turnExplanationSchema = z.object({
  turnId: z.string().min(1),
  sequence: z.number().int(),
  policyVersionId: z.number().int(),
  currentActivePolicyVersion: z.number().int(),
  playerInputEventId: z.number().int().nullable(),
  gmResponseEventId: z.number().int().nullable(),
  audit: z.array(ownerAuditItemSchema)
});

const { engine, judgment, tone } = campaignPolicySchema.shape;

/**
 * The campaign's active policy as the owner reads it: its version, the engine policy and the
 * summary of its judgment and tone, which the GM is given.
 */
export const activePolicySchema = z.object({
  version: z.number().int(),
  enginePolicy: z.object(engine.shape),
  policySummary: z.object({ version: z.number().int(), ...judgment.shape, ...tone.shape })
});

/** One field that differs between two policy versions, by its dotted path. */
export const policyDiffEntrySchema = z.object({
  path: z.string().min(1),
  from: z.unknown(),
  to: z.unknown()
});

/** A policy version, the one a tool wrote or activated. */
export const policyVersionSchema = z.object({
  version: z.number().int()
});
