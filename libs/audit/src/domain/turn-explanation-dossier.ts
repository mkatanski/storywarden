import type { OwnerAuditEntry, TurnExplanationDossier } from './audit.types';

export function buildTurnExplanationDossier(input: {
  turn: {
    id: string;
    sequence: number;
    policyVersionId: number;
    playerInputEventId: number | null;
    gmResponseEventId: number | null;
  };
  currentActivePolicyVersion: number;
  explanations: OwnerAuditEntry[];
}): TurnExplanationDossier {
  return {
    turnId: input.turn.id,
    sequence: input.turn.sequence,
    policyVersionId: input.turn.policyVersionId,
    currentActivePolicyVersion: input.currentActivePolicyVersion,
    playerInputEventId: input.turn.playerInputEventId,
    gmResponseEventId: input.turn.gmResponseEventId,
    explanations: input.explanations
  };
}
