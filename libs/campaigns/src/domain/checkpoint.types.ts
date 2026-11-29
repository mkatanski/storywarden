/**
 * A checkpoint to save: a snapshot of play under a label, in the session it was taken in and that
 * session's campaign, whose loads are the only ones that find it.
 */
export type NewCheckpoint = {
  campaignId: string;
  sessionId: string;
  label: string;
  snapshot: unknown;
};
