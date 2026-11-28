import { z } from 'zod';
import type { RuntimeSubjectRef } from '@storywarden/shared/domain';
import { progressionScopeTypeSchema } from '../progression-record.types';

// The records of the projected combat state, as the combat state repository reads and writes
// them. Each schema is the row its table returns.

/** Per-session pointers: the active encounter, travel and rest, and the last applied sequence. */
export const sessionCombatRowSchema = z.object({
  sessionId: z.string(),
  activeEncounterId: z.string().nullable(),
  activeTravelStateId: z.string().nullable(),
  activeRestStateId: z.string().nullable(),
  lastProgressionSequence: z.number().int()
});

export type SessionCombatState = z.infer<typeof sessionCombatRowSchema>;

export const elapsedRowSchema = z.object({
  scopeType: progressionScopeTypeSchema,
  scopeId: z.string(),
  unit: z.string(),
  totalAmount: z.number().int()
});

export type ElapsedState = z.infer<typeof elapsedRowSchema>;

/** One scope's elapsed-time total for one unit. */
export type ElapsedKey = Omit<ElapsedState, 'totalAmount'>;

/** Adds `amount` to the scope's total for the unit. */
export type ElapsedIncrement = ElapsedKey & { amount: number };

export const counterRowSchema = z.object({
  scopeType: progressionScopeTypeSchema,
  scopeId: z.string(),
  counterKey: z.string(),
  value: z.number().int()
});

export type CounterState = z.infer<typeof counterRowSchema>;

/** One scope's value of one counter. */
export type CounterKey = Omit<CounterState, 'value'>;

const encounterStatusSchema = z.enum(['active', 'ended']);

export const encounterRowSchema = z.object({
  encounterId: z.string(),
  sessionId: z.string(),
  status: encounterStatusSchema,
  activeCombatantId: z.string().nullable(),
  activeTurnNumber: z.number().int(),
  initiativeOrderVersion: z.number().int().nullable()
});

export type EncounterState = z.infer<typeof encounterRowSchema>;

export const participationStatusSchema = z.enum(['active', 'removed', 'defeated']);

export type EncounterCombatantState = {
  combatantId: string;
  encounterId: string;
  subject: RuntimeSubjectRef;
  displayName: string;
  sideKey: string | null;
  participationStatus: z.infer<typeof participationStatusSchema>;
  initiativeRank: number | null;
  initiativeScore: number | null;
  tieBreaker: number | null;
};

const slotStateSchema = z.enum(['open', 'consumed', 'unavailable']);

export const combatantSlotRowSchema = z.object({
  slotKey: z.string(),
  state: slotStateSchema
});

export type CombatantSlotState = z.infer<typeof combatantSlotRowSchema>;

const travelStatusSchema = z.enum(['active', 'ended']);

export const travelStateRowSchema = z.object({
  travelStateId: z.string(),
  sessionId: z.string(),
  paceId: z.string(),
  status: travelStatusSchema,
  metadataJson: z.string()
});

export type TravelState = z.infer<typeof travelStateRowSchema>;

const restStatusSchema = z.enum(['in_progress', 'completed', 'interrupted']);

export const restStateRowSchema = z.object({
  restStateId: z.string(),
  sessionId: z.string(),
  restKindId: z.string(),
  status: restStatusSchema,
  metadataJson: z.string()
});

export type RestState = z.infer<typeof restStateRowSchema>;
