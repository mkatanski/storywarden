import { z } from 'zod';

export const turnStatusSchema = z.enum(['in_progress', 'completed', 'failed']);

/** A full `turns` row, as `get` and `getLatestForSession` return it. */
export const turnRecordSchema = z.object({
  id: z.string(),
  sessionId: z.string(),
  sequence: z.number().int(),
  policyVersionId: z.number().int(),
  status: turnStatusSchema,
  playerInputEventId: z.number().int().nullable(),
  gmResponseEventId: z.number().int().nullable(),
  startedAt: z.string(),
  completedAt: z.string().nullable()
});

export type TurnRecord = z.infer<typeof turnRecordSchema>;

/** What `start` returns: the new turn, still in progress. */
export type StartedTurn = Pick<TurnRecord, 'id' | 'sessionId' | 'sequence' | 'policyVersionId'> & {
  status: 'in_progress';
};
