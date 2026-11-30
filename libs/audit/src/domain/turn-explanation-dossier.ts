import type { AuditEventEntry, OwnerAuditEntry, TurnExplanationDossier } from './audit.types';
import { ownerAuditOf } from './owner-audit';

/**
 * The dossier of one turn: the turn, the campaign's active policy version to compare it with, and
 * the turn's owner audit, merged from its explanations and its events as the session's owner audit
 * is: its rolls, whatever their visibility, and its other events the players do not see.
 */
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
  events: AuditEventEntry[];
}): TurnExplanationDossier {
  return {
    turnId: input.turn.id,
    sequence: input.turn.sequence,
    policyVersionId: input.turn.policyVersionId,
    currentActivePolicyVersion: input.currentActivePolicyVersion,
    playerInputEventId: input.turn.playerInputEventId,
    gmResponseEventId: input.turn.gmResponseEventId,
    audit: ownerAuditOf(input.explanations, input.events)
  };
}
