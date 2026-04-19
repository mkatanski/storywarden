import type { OwnerAuditEntry, TurnExplanationDossier } from './types.js';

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

export function serializeTurnExplanation(dossier: TurnExplanationDossier | null) {
  if (!dossier) {
    return 'Explain turn: no recorded turn found.';
  }

  if (dossier.explanations.length === 0) {
    return `Explain turn: ${JSON.stringify(
      {
        ...dossier,
        message: 'No hidden or policy-relevant decisions recorded for this turn.'
      },
      null,
      2
    )}`;
  }

  return `Explain turn: ${JSON.stringify(dossier, null, 2)}`;
}
