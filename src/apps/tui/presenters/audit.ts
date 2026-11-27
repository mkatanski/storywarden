import type { AuditEntry, SessionHandle } from '#use-cases/index.js';

type TurnExplanation = ReturnType<SessionHandle['explainTurn']>;

export function presentAudit(entries: AuditEntry[]): string {
  if (entries.length === 0) {
    return 'Audit: no hidden mechanics recorded yet.';
  }

  return `Audit: ${JSON.stringify(
    entries.map((entry) =>
      'explanationRef' in entry
        ? entry
        : {
            kind: entry.kind,
            payload: entry.payload,
            visibility: entry.visibility
          }
    ),
    null,
    2
  )}`;
}

export function presentTurnExplanation(dossier: TurnExplanation): string {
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
