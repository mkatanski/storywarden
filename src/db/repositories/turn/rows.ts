/** A full `turns` row, as `get` and `getLatestForSession` return it. */
export type TurnRecord = {
  id: string;
  sessionId: string;
  sequence: number;
  policyVersionId: number;
  status: 'in_progress' | 'completed' | 'failed';
  playerInputEventId: number | null;
  gmResponseEventId: number | null;
  startedAt: string;
  completedAt: string | null;
};
