import { z } from 'zod';

export const visibilitySchema = z.enum([
  'public',
  'gm_hidden',
  'owner_audit',
  'reveal_later'
]);

export type Visibility = z.infer<typeof visibilitySchema>;

export type AuditEventEntry = {
  eventId: number;
  kind: string;
  payload: unknown;
  visibility: Visibility;
  turnId: string | null;
  policyVersionId: number | null;
  createdAt?: string | null;
};

export type OwnerAuditEntry = {
  explanationRef: string;
  eventId: number;
  turnId: string;
  policyVersionId: number;
  stateIds: string[];
  visibility: Visibility;
  decisionKind: string;
  summary: string;
  outcomeEventId: number | null;
  createdAt: string;
};

export type TurnExplanationDossier = {
  turnId: string;
  sequence: number;
  policyVersionId: number;
  currentActivePolicyVersion: number;
  playerInputEventId: number | null;
  gmResponseEventId: number | null;
  explanations: OwnerAuditEntry[];
};
